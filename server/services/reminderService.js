import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import { careEventBus } from './eventBus.js';
import { getFamilyCareTeamUserIds } from './authorizationService.js';
import { formatDateTimeInZone, resolveValidTimeZone, zonedDateTimeToUtc } from '../utils/dates.js';

/**
 * Resolves any open MedicationReminderState when a schedule is recorded, cancelled, or discontinued.
 */
export async function resolveReminderStateForSchedule(
  db,
  scheduleId,
  reason = 'RECORDED',
  now = new Date()
) {
  if (!scheduleId) return;
  await db.medicationReminderState.updateMany({
    where: { scheduleId, resolvedAt: null },
    data: {
      resolvedAt: now,
      resolutionReason: reason,
    },
  });
}

/**
 * Evaluates all active PENDING schedules whose scheduled time has arrived and creates
 * persistent, deduplicated in-app notifications (due at T+0, repeating overdue every N min,
 * with escalation after threshold). Safe across concurrent workers, tabs, and restarts.
 */
export async function processDueAndOverdueReminders(now = new Date()) {
  const intervalMin = Math.max(1, Number(env.reminderIntervalMinutes || 5));
  const escalationThreshold = Math.max(1, Number(env.reminderEscalationThreshold || 3));
  const maxAlerts = Math.max(escalationThreshold, Number(env.reminderMaxAlerts || 6));
  const intervalMs = intervalMin * 60 * 1000;
  const overdueOffsetMs = intervalMin * 60 * 1000;

  const candidateSchedules = await prisma.medicationSchedule.findMany({
    where: {
      isActive: true,
      status: 'PENDING',
      medication: { isActive: true },
    },
    include: {
      medication: {
        select: { id: true, name: true, dosage: true, timingInstruction: true },
      },
      patient: { select: { id: true, fullName: true } },
      family: { select: { id: true, familyName: true, careTimezone: true } },
      record: { select: { id: true } },
      reminderState: true,
    },
  });

  let dueAlertsSent = 0;
  let overdueAlertsSent = 0;
  let escalatedCount = 0;

  for (const sched of candidateSchedules) {
    if (sched.record) {
      if (sched.reminderState && !sched.reminderState.resolvedAt) {
        await resolveReminderStateForSchedule(prisma, sched.id, 'ALREADY_RECORDED', now);
      }
      continue;
    }

    const tz = resolveValidTimeZone(sched.careTimezone || sched.family?.careTimezone);
    const scheduledAtUtc = sched.scheduledAtUtc
      ? new Date(sched.scheduledAtUtc)
      : zonedDateTimeToUtc(sched.scheduledDate, sched.scheduledTime, tz);

    if (now.getTime() < scheduledAtUtc.getTime()) {
      continue;
    }

    // Ensure a reminderState row exists (idempotent)
    let state = sched.reminderState;
    if (!state) {
      try {
        state = await prisma.medicationReminderState.create({
          data: { scheduleId: sched.id },
        });
      } catch {
        state = await prisma.medicationReminderState.findUnique({
          where: { scheduleId: sched.id },
        });
      }
    }

    if (!state || state.resolvedAt) continue;

    const recipients = await getFamilyCareTeamUserIds(sched.familyId, sched.patientId);
    if (recipients.length === 0) continue;

    const formattedTime = formatDateTimeInZone(scheduledAtUtc, tz);

    // 1. Due alert at scheduled time (once per schedule)
    if (!state.dueNotifiedAt) {
      const claim = await prisma.medicationReminderState.updateMany({
        where: { id: state.id, dueNotifiedAt: null, resolvedAt: null },
        data: { dueNotifiedAt: now },
      });

      if (claim.count === 1) {
        await prisma.$transaction(
          recipients.map((userId) =>
            prisma.notification.create({
              data: {
                userId,
                type: 'MEDICATION_DUE',
                title: `Medication Due: ${sched.medication.name}`,
                message: `${sched.medication.name} (${sched.medication.dosage}) for ${sched.patient.fullName} is due at ${formattedTime}.`,
                relatedEntityType: 'MedicationSchedule',
                relatedEntityId: sched.id,
              },
            })
          )
        );
        careEventBus.emitToUsers(recipients, {
          type: 'MEDICATION_DUE_ALERT',
          domain: 'medications',
          action: 'due',
          entityId: sched.id,
          familyId: sched.familyId,
          patientId: sched.patientId,
          title: `Medication Due: ${sched.medication.name}`,
          message: `${sched.patient.fullName} — scheduled for ${sched.scheduledTime} (${tz})`,
          toastType: 'warning',
        });
        dueAlertsSent += 1;
        state.dueNotifiedAt = now;
      }
    }

    // 2. Repeating overdue alert every intervalMin (default 5 min) after scheduled time
    const overdueAtMs = scheduledAtUtc.getTime() + overdueOffsetMs;
    if (now.getTime() < overdueAtMs) continue;
    if (state.acknowledgedAt || state.overdueAlertCount >= maxAlerts) continue;

    const lastOverdueMs = state.lastOverdueNotifiedAt
      ? new Date(state.lastOverdueNotifiedAt).getTime()
      : null;

    const readyForOverdue =
      lastOverdueMs === null || now.getTime() - lastOverdueMs >= intervalMs;

    if (!readyForOverdue) continue;

    // Optimistic conditional lock so concurrent workers / instances cannot double-send
    const claim = await prisma.medicationReminderState.updateMany({
      where: {
        id: state.id,
        resolvedAt: null,
        acknowledgedAt: null,
        overdueAlertCount: state.overdueAlertCount,
        ...(lastOverdueMs === null
          ? { lastOverdueNotifiedAt: null }
          : { lastOverdueNotifiedAt: state.lastOverdueNotifiedAt }),
      },
      data: {
        lastOverdueNotifiedAt: now,
        overdueAlertCount: state.overdueAlertCount + 1,
        ...(state.overdueAlertCount + 1 >= escalationThreshold && !state.escalatedAt
          ? { escalatedAt: now }
          : {}),
      },
    });

    if (claim.count === 1) {
      const nextCount = state.overdueAlertCount + 1;
      const isEscalated = nextCount >= escalationThreshold;
      const minutesOverdue = Math.max(
        intervalMin,
        Math.round((now.getTime() - scheduledAtUtc.getTime()) / 60000)
      );

      await prisma.$transaction(
        recipients.map((userId) =>
          prisma.notification.create({
            data: {
              userId,
              type: isEscalated ? 'MEDICATION_ESCALATION' : 'MEDICATION_OVERDUE',
              title: isEscalated
                ? `Escalated Overdue Alert (#${nextCount}): ${sched.medication.name}`
                : `Overdue Medication Reminder: ${sched.medication.name}`,
              message: `${sched.medication.name} (${sched.medication.dosage}) for ${sched.patient.fullName} (scheduled ${sched.scheduledDate} ${sched.scheduledTime}) has been pending for ${minutesOverdue} min. Please record administration or document why it was not given.`,
              relatedEntityType: 'MedicationSchedule',
              relatedEntityId: sched.id,
            },
          })
        )
      );

      careEventBus.emitToUsers(recipients, {
        type: isEscalated ? 'MEDICATION_ESCALATED' : 'MEDICATION_OVERDUE',
        domain: 'medications',
        action: 'overdue',
        entityId: sched.id,
        familyId: sched.familyId,
        patientId: sched.patientId,
        title: isEscalated
          ? `Escalated Overdue Alert: ${sched.medication.name}`
          : `Overdue Medication: ${sched.medication.name}`,
        message: `${sched.patient.fullName} — ${minutesOverdue} min overdue`,
        toastType: 'error',
      });

      overdueAlertsSent += 1;
      if (isEscalated) escalatedCount += 1;
    }
  }

  return { dueAlertsSent, overdueAlertsSent, escalatedCount };
}
