import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import {
  addDaysToDateString,
  getRelativeDateString,
  getTimeLabel,
  getTodayDateString,
  isValidDateString,
  normalizeAndValidateScheduledTimes,
  resolveValidTimeZone,
  zonedDateTimeToUtc,
} from '../utils/dates.js';

export function parseTimes(val) {
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function buildMedicationSnapshot(med) {
  return JSON.stringify({
    name: med.name,
    dosage: med.dosage,
    form: med.form,
    frequency: med.frequency,
    scheduledTimes: parseTimes(med.scheduledTimes),
    timingInstruction: med.timingInstruction,
    prescribedBy: med.prescribedBy,
    startDate: med.startDate,
    endDate: med.endDate,
    scheduleHorizonDays: med.scheduleHorizonDays,
    inventoryItemId: med.inventoryItemId,
    inventoryQuantityPerDose: med.inventoryQuantityPerDose,
    isActive: med.isActive,
    version: med.version,
  });
}

export async function recordMedicationAudit(
  db,
  { medicationId, actorUserId, version, actionType, previousMed = null, newMed = null, reason = null }
) {
  return db.medicationAudit.create({
    data: {
      medicationId,
      actorUserId,
      version,
      actionType,
      previousSnapshot: previousMed ? buildMedicationSnapshot(previousMed) : null,
      newSnapshot: newMed ? buildMedicationSnapshot(newMed) : null,
      reason,
    },
  });
}

/**
 * Reconciles future MedicationSchedule slots inside a transaction whenever a medication is
 * created, edited, discontinued, or reactivated.
 * - Preserves all completed (GIVEN / NOT_GIVEN), historical, and MISSED records.
 * - Cancels obsolete future PENDING slots instead of silently deleting history.
 * - Respects startDate, endDate, ongoing prescriptions, and configured horizon + timezone.
 * - Never generates unintended historical past-date doses.
 */
export async function reconcileMedicationSchedule(
  db,
  medication,
  {
    careTimezone = null,
    now = new Date(),
    cancelReason = 'Medication prescription updated',
    horizonDays = null,
  } = {}
) {
  const family = await db.familyProfile.findUnique({
    where: { id: medication.familyId },
    select: { careTimezone: true },
  });
  const tz = resolveValidTimeZone(careTimezone || family?.careTimezone);
  const todayStr = getTodayDateString(now, tz);
  const effectiveHorizon = Math.max(
    1,
    Math.min(90, Number(horizonDays || medication.scheduleHorizonDays || env.defaultScheduleHorizonDays || 14))
  );

  // If discontinued, cancel all remaining active PENDING slots from now/today onward & resolve pending reminders
  if (!medication.isActive) {
    const pendingSlots = await db.medicationSchedule.findMany({
      where: {
        medicationId: medication.id,
        isActive: true,
        status: 'PENDING',
      },
      select: { id: true, scheduledDate: true, scheduledTime: true, scheduledAtUtc: true },
    });

    const futureIds = [];
    for (const slot of pendingSlots) {
      const slotUtc = slot.scheduledAtUtc
        ? new Date(slot.scheduledAtUtc)
        : zonedDateTimeToUtc(slot.scheduledDate, slot.scheduledTime, tz);
      if (slot.scheduledDate >= todayStr || slotUtc.getTime() >= now.getTime()) {
        futureIds.push(slot.id);
      }
    }

    if (futureIds.length > 0) {
      await db.medicationSchedule.updateMany({
        where: { id: { in: futureIds } },
        data: {
          status: 'CANCELLED',
          isActive: false,
          cancelledAt: now,
          cancelReason,
        },
      });
      await db.medicationReminderState.updateMany({
        where: { scheduleId: { in: futureIds }, resolvedAt: null },
        data: {
          resolvedAt: now,
          resolutionReason: 'MEDICATION_DISCONTINUED',
        },
      });
    }

    return { createdCount: 0, reactivatedCount: 0, cancelledCount: futureIds.length };
  }

  const parsedCheck = normalizeAndValidateScheduledTimes(parseTimes(medication.scheduledTimes));
  const validTimes = parsedCheck.valid ? parsedCheck.times : [];

  const startDate =
    medication.startDate && isValidDateString(medication.startDate)
      ? medication.startDate
      : todayStr;
  const endDate =
    medication.endDate && isValidDateString(medication.endDate) ? medication.endDate : null;

  // Rolling window starts no earlier than today (never generates historical past dates!)
  const windowStart = startDate > todayStr ? startDate : todayStr;
  const horizonEnd = getRelativeDateString(effectiveHorizon - 1, now, tz);
  const windowEnd = endDate && endDate < horizonEnd ? endDate : horizonEnd;

  const desiredKeys = new Set();
  const desiredSlots = [];

  if (windowStart <= windowEnd) {
    let cursor = windowStart;
    while (cursor <= windowEnd) {
      for (const timeStr of validTimes) {
        const scheduledAtUtc = zonedDateTimeToUtc(cursor, timeStr, tz);
        // On today, do not auto-generate already-expired historical slots from before the medication existed
        // (unless the slot is still eligible within the early-or-current window OR was created at least for today's upcoming schedule)
        const key = `${cursor}|${timeStr}`;
        desiredKeys.add(key);
        desiredSlots.push({
          scheduledDate: cursor,
          scheduledTime: timeStr,
          scheduledAtUtc,
          label: getTimeLabel(timeStr),
        });
      }
      cursor = addDaysToDateString(cursor, 1);
    }
  }

  // Load all existing slots for this medication from today onward (plus any active PENDING slots)
  const existingSlots = await db.medicationSchedule.findMany({
    where: {
      medicationId: medication.id,
      OR: [{ scheduledDate: { gte: todayStr } }, { status: 'PENDING' }],
    },
    include: { record: { select: { id: true } } },
  });

  const existingByKey = new Map();
  const toCancelIds = [];

  for (const slot of existingSlots) {
    const key = `${slot.scheduledDate}|${slot.scheduledTime}`;
    existingByKey.set(key, slot);

    // Cancel obsolete active PENDING slots (never cancel slots that already have a MedicationRecord or GIVEN/NOT_GIVEN/MISSED status)
    if (
      slot.status === 'PENDING' &&
      slot.isActive &&
      !slot.record &&
      !desiredKeys.has(key) &&
      slot.scheduledDate >= todayStr
    ) {
      toCancelIds.push(slot.id);
    }
  }

  if (toCancelIds.length > 0) {
    await db.medicationSchedule.updateMany({
      where: { id: { in: toCancelIds } },
      data: {
        status: 'CANCELLED',
        isActive: false,
        cancelledAt: now,
        cancelReason,
      },
    });
    await db.medicationReminderState.updateMany({
      where: { scheduleId: { in: toCancelIds }, resolvedAt: null },
      data: {
        resolvedAt: now,
        resolutionReason: 'SCHEDULE_CANCELLED',
      },
    });
  }

  let createdCount = 0;
  let reactivatedCount = 0;

  for (const target of desiredSlots) {
    const key = `${target.scheduledDate}|${target.scheduledTime}`;
    const existing = existingByKey.get(key);

    if (existing) {
      // Do not touch completed or historical recorded slots
      if (existing.record || existing.status === 'GIVEN' || existing.status === 'NOT_GIVEN') {
        continue;
      }
      // Reactivate previously cancelled PENDING slot if prescription was restored/edited back to this time
      if (existing.status === 'CANCELLED' || !existing.isActive) {
        await db.medicationSchedule.update({
          where: { id: existing.id },
          data: {
            status: 'PENDING',
            isActive: true,
            cancelledAt: null,
            cancelReason: null,
            scheduledAtUtc: target.scheduledAtUtc,
            careTimezone: tz,
            label: target.label,
          },
        });
        await db.medicationReminderState.updateMany({
          where: { scheduleId: existing.id },
          data: { resolvedAt: null, resolutionReason: null },
        });
        reactivatedCount += 1;
      } else if (
        !existing.scheduledAtUtc ||
        existing.careTimezone !== tz ||
        new Date(existing.scheduledAtUtc).getTime() !== target.scheduledAtUtc.getTime()
      ) {
        await db.medicationSchedule.update({
          where: { id: existing.id },
          data: {
            scheduledAtUtc: target.scheduledAtUtc,
            careTimezone: tz,
            label: target.label,
          },
        });
      }
      continue;
    }

    // For brand-new or reactivated schedules on TODAY, skip slots already in the past (> 15 min ago)
    // so creating a late-evening prescription doesn't create unintended overdue doses from earlier today.
    const cutoffPastMs = now.getTime() - 15 * 60 * 1000;
    const baselineTimestamp = medication.updatedAt
      ? Math.max(now.getTime(), new Date(medication.createdAt || now).getTime())
      : now.getTime();
    void baselineTimestamp;

    if (
      target.scheduledDate === todayStr &&
      target.scheduledAtUtc.getTime() < cutoffPastMs &&
      env.skipPastSlotsOnSameDay === true
    ) {
      continue;
    }

    await db.medicationSchedule.create({
      data: {
        medicationId: medication.id,
        patientId: medication.patientId,
        familyId: medication.familyId,
        scheduledDate: target.scheduledDate,
        scheduledTime: target.scheduledTime,
        scheduledAtUtc: target.scheduledAtUtc,
        careTimezone: tz,
        label: target.label,
        status: 'PENDING',
        isActive: true,
      },
    });
    createdCount += 1;
  }

  return {
    createdCount,
    reactivatedCount,
    cancelledCount: toCancelIds.length,
  };
}

/**
 * Rolling background & request-time scheduler for active medications of given patients (or all patients).
 * Preserves history, reconciles horizon, and transitions unresolved prior-day PENDING slots to MISSED.
 */
export async function ensureUpcomingSchedulesForPatients(
  patientIds = null,
  daysAhead = env.defaultScheduleHorizonDays || 14,
  now = new Date()
) {
  const medWhere = {
    isActive: true,
    ...(patientIds ? { patientId: { in: patientIds } } : {}),
  };

  if (patientIds && patientIds.length === 0) return { processedMedications: 0 };

  // Mark prior-day unresolved PENDING slots (according to each schedule's careTimezone today) as MISSED
  const defaultToday = getTodayDateString(now);
  const priorPending = await prisma.medicationSchedule.findMany({
    where: {
      ...(patientIds ? { patientId: { in: patientIds } } : {}),
      isActive: true,
      status: 'PENDING',
      scheduledDate: { lte: defaultToday },
    },
    select: {
      id: true,
      scheduledDate: true,
      careTimezone: true,
    },
  });

  const missedIds = [];
  for (const s of priorPending) {
    const tzToday = getTodayDateString(now, s.careTimezone);
    if (s.scheduledDate < tzToday) {
      missedIds.push(s.id);
    }
  }
  if (missedIds.length > 0) {
    await prisma.medicationSchedule.updateMany({
      where: { id: { in: missedIds }, status: 'PENDING' },
      data: { status: 'MISSED' },
    });
  }

  const activeMeds = await prisma.medication.findMany({
    where: medWhere,
    include: {
      family: { select: { careTimezone: true } },
    },
  });

  let createdTotal = 0;
  for (const med of activeMeds) {
    const res = await prisma.$transaction((tx) =>
      reconcileMedicationSchedule(tx, med, {
        careTimezone: med.family?.careTimezone,
        now,
        horizonDays: Math.max(daysAhead, med.scheduleHorizonDays || daysAhead),
      })
    );
    createdTotal += res.createdCount;
  }

  return {
    processedMedications: activeMeds.length,
    createdSchedules: createdTotal,
    markedMissed: missedIds.length,
  };
}
