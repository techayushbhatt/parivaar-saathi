import express from 'express';
import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedFamilyIds,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import { ensureUpcomingSchedulesForPatients } from '../services/scheduleService.js';
import { careEventBus } from '../services/eventBus.js';
import { computePatientAdherence, getEffectiveRecordOutcome } from '../services/adherenceService.js';
import {
  evaluateScheduleState,
  getTodayDateString,
  resolveValidTimeZone,
} from '../utils/dates.js';
import { ForbiddenError, NotFoundError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// GET /api/events — Authenticated Server-Sent Events (SSE) real-time sync stream
router.get('/events', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const client = careEventBus.addClient(req.user.id, res);

  // Initial connected handshake event
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      userId: req.user.id,
      serverTimeUtc: new Date().toISOString(),
    })}\n\n`
  );

  // Recover missed events if browser reconnected with Last-Event-ID or ?lastEventId=
  const lastEventId =
    req.headers['last-event-id'] || (req.query.lastEventId ? String(req.query.lastEventId) : null);
  if (lastEventId) {
    const missed = careEventBus.getMissedEvents(req.user.id, String(lastEventId));
    for (const evt of missed) {
      res.write(`id: ${evt.id}\nevent: care-sync\ndata: ${JSON.stringify(evt)}\n\n`);
    }
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      careEventBus.removeClient(req.user.id, client);
    }
  }, 25000);

  if (typeof heartbeat.unref === 'function') {
    heartbeat.unref();
  }

  req.on('close', () => {
    clearInterval(heartbeat);
    careEventBus.removeClient(req.user.id, client);
  });
});

// GET /api/notifications
router.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const unreadOnly = req.query.unreadOnly === 'true';

    const notifications = await prisma.notification.findMany({
      where: {
        userId: req.user.id,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const unreadCount = await prisma.notification.count({
      where: { userId: req.user.id, isRead: false },
    });

    res.json({
      success: true,
      data: { notifications, unreadCount },
    });
  })
);

// PATCH /api/notifications/:id/read
router.patch(
  '/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const notif = await prisma.notification.findUnique({
      where: { id: req.params.id },
    });
    if (!notif) {
      throw new NotFoundError('Notification not found.');
    }
    if (notif.userId !== req.user.id) {
      throw new ForbiddenError('You can only update your own notifications.');
    }

    const updated = await prisma.notification.update({
      where: { id: notif.id },
      data: { isRead: true, readAt: new Date() },
    });

    careEventBus.emitToUsers([req.user.id], {
      type: 'NOTIFICATION_READ',
      domain: 'notifications',
      action: 'read',
      entityId: updated.id,
      actorUserId: req.user.id,
    });

    res.json({ success: true, data: { notification: updated } });
  })
);

// PATCH /api/notifications/read-all
router.patch(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    careEventBus.emitToUsers([req.user.id], {
      type: 'NOTIFICATIONS_ALL_READ',
      domain: 'notifications',
      action: 'read_all',
      actorUserId: req.user.id,
    });
    res.json({ success: true, message: 'All notifications marked as read.' });
  })
);

// POST /api/reminders/:scheduleId/acknowledge — Acknowledge active overdue escalation without faking administration
router.post(
  '/reminders/:scheduleId/acknowledge',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role === 'PATIENT') {
      throw new ForbiddenError('Only nurses or family members can acknowledge dose reminders.');
    }
    const sched = await prisma.medicationSchedule.findUnique({
      where: { id: req.params.scheduleId },
    });
    if (!sched) {
      throw new NotFoundError('Medication schedule not found.');
    }
    await assertCanAccessPatient(req.user, sched.patientId);

    const now = new Date();
    const state = await prisma.medicationReminderState.upsert({
      where: { scheduleId: sched.id },
      update: {
        acknowledgedAt: now,
        acknowledgedByUserId: req.user.id,
      },
      create: {
        scheduleId: sched.id,
        acknowledgedAt: now,
        acknowledgedByUserId: req.user.id,
      },
    });

    res.json({ success: true, data: { reminderState: state } });
  })
);

// GET /api/activity-logs — Activity History (separate from Proof History!)
router.get(
  '/activity-logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, entityType } = req.query;
    const familyIds = await getAuthorizedFamilyIds(req.user);
    const patientIds = await getAuthorizedPatientIds(req.user);

    if (familyId) {
      await assertCanAccessFamily(req.user, String(familyId));
    }
    if (patientId) {
      await assertCanAccessPatient(req.user, String(patientId));
    }

    const where =
      req.user.role === 'PATIENT'
        ? {
            patientId: { in: patientIds },
            ...(entityType ? { entityType: String(entityType) } : {}),
          }
        : {
            OR: [
              { familyId: { in: familyId ? [String(familyId)] : familyIds } },
              { patientId: { in: patientId ? [String(patientId)] : patientIds } },
            ],
            ...(patientId ? { patientId: String(patientId) } : {}),
            ...(familyId ? { familyId: String(familyId) } : {}),
            ...(entityType ? { entityType: String(entityType) } : {}),
          };

    const logs = await prisma.activityLog.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, role: true } },
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });

    res.json({ success: true, data: { logs } });
  })
);

// GET /api/dashboard — Authoritative full-count metrics + role-filtered preview lists
router.get(
  '/dashboard',
  requireAuth,
  asyncHandler(async (req, res) => {
    const now = new Date();
    const userTz = resolveValidTimeZone(req.user?.preferences?.timezone || env.careTimezone);
    const today = getTodayDateString(now, userTz);

    const familyIds = await getAuthorizedFamilyIds(req.user);
    const patientIds = await getAuthorizedPatientIds(req.user);

    await ensureUpcomingSchedulesForPatients(patientIds, env.defaultScheduleHorizonDays, now);

    // Query ALL unresolved schedules (today PENDING + prior unresolved MISSED without a record) for accurate totals
    const [
      allUnresolvedSchedules,
      recentRecords,
      upcomingAppointments,
      upcomingAppointmentsCount,
      careTasks,
      upcomingCareTasksCount,
      notifications,
      unreadNotificationsCount,
      inventoryItems,
      openComplaintsCount,
    ] = await Promise.all([
      patientIds.length
        ? prisma.medicationSchedule.findMany({
            where: {
              patientId: { in: patientIds },
              isActive: true,
              status: { in: ['PENDING', 'MISSED'] },
              record: { is: null },
              scheduledDate: { lte: today },
            },
            include: {
              medication: {
                select: { id: true, name: true, dosage: true, timingInstruction: true, isActive: true },
              },
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true, careTimezone: true } },
              record: { select: { id: true } },
            },
            orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
          })
        : [],
      patientIds.length
        ? prisma.medicationRecord.findMany({
            where: { patientId: { in: patientIds } },
            include: {
              medication: { select: { id: true, name: true, dosage: true } },
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true, careTimezone: true } },
              nurse: { select: { id: true, name: true } },
              attachments: { select: { id: true } },
              audits: { orderBy: { createdAt: 'asc' } },
            },
            orderBy: { recordedAt: 'desc' },
            take: 8,
          })
        : [],
      patientIds.length
        ? prisma.appointment.findMany({
            where: {
              patientId: { in: patientIds },
              status: { in: ['SCHEDULED', 'RESCHEDULED'] },
              appointmentDate: { gte: today },
            },
            include: {
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true } },
            },
            orderBy: [{ appointmentDate: 'asc' }, { appointmentTime: 'asc' }],
            take: 6,
          })
        : [],
      patientIds.length
        ? prisma.appointment.count({
            where: {
              patientId: { in: patientIds },
              status: { in: ['SCHEDULED', 'RESCHEDULED'] },
              appointmentDate: { gte: today },
            },
          })
        : 0,
      patientIds.length
        ? prisma.careTask.findMany({
            where: {
              patientId: { in: patientIds },
              status: { in: ['PENDING', 'IN_PROGRESS'] },
            },
            include: {
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true } },
            },
            orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
            take: 8,
          })
        : [],
      patientIds.length
        ? prisma.careTask.count({
            where: {
              patientId: { in: patientIds },
              status: { in: ['PENDING', 'IN_PROGRESS'] },
            },
          })
        : 0,
      prisma.notification.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.notification.count({
        where: { userId: req.user.id, isRead: false },
      }),
      familyIds.length && req.user.role !== 'PATIENT'
        ? prisma.medicineInventory.findMany({
            where: { familyId: { in: familyIds } },
          })
        : [],
      familyIds.length && req.user.role !== 'PATIENT'
        ? prisma.complaint.count({
            where: {
              familyId: { in: familyIds },
              status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS'] },
            },
          })
        : 0,
    ]);

    const enrichedUnresolved = allUnresolvedSchedules
      .filter((s) => s.medication?.isActive !== false)
      .map((s) => {
        const evalState = evaluateScheduleState(s, now, env.earlyRecordingWindowMinutes);
        return {
          ...s,
          scheduledAtUtc: evalState.scheduledAtUtc.toISOString(),
          availableFrom: evalState.availableFrom.toISOString(),
          displayStatus: s.status === 'MISSED' ? 'OVERDUE' : evalState.displayStatus,
          canRecord: evalState.canRecord,
          isOverdue: s.status === 'MISSED' || evalState.isOverdue,
        };
      });

    const todaySchedules = enrichedUnresolved.filter((s) => s.scheduledDate === today);
    const overdueSchedules = enrichedUnresolved.filter((s) => s.isOverdue);
    const lowStockItems = inventoryItems.filter(
      (i) => i.currentStock <= i.lowStockThreshold
    );

    // Next pending upcoming/due schedule if nothing today
    const futureNext =
      todaySchedules[0] ||
      (patientIds.length
        ? await prisma.medicationSchedule.findFirst({
            where: {
              patientId: { in: patientIds },
              isActive: true,
              status: 'PENDING',
              scheduledDate: { gte: today },
              medication: { isActive: true },
            },
            include: {
              medication: { select: { id: true, name: true, dosage: true, timingInstruction: true } },
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true, careTimezone: true } },
            },
            orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
          })
        : null);

    // Aggregate 30-day adherence across authorized patients (full DB counts, N/A if 0)
    const patientAdherenceList = await Promise.all(
      patientIds.map((pid) => computePatientAdherence(pid, { period: '30d', timeZone: userTz, now }))
    );
    const aggNumerator = patientAdherenceList.reduce((acc, a) => acc + a.numerator, 0);
    const aggDenominator = patientAdherenceList.reduce((acc, a) => acc + a.denominator, 0);
    const aggAdherenceRate =
      aggDenominator > 0 ? Math.round((aggNumerator / aggDenominator) * 100) : null;

    const recentActivity =
      patientIds.length > 0
        ? await prisma.activityLog.findMany({
            where:
              req.user.role === 'PATIENT'
                ? { patientId: { in: patientIds } }
                : { familyId: { in: familyIds } },
            include: {
              user: { select: { id: true, name: true, role: true } },
              patient: { select: { id: true, fullName: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 8,
          })
        : [];

    res.json({
      success: true,
      data: {
        serverTimeUtc: now.toISOString(),
        careTimezone: userTz,
        stats: {
          assignedFamiliesCount: familyIds.length,
          patientsCount: patientIds.length,
          upcomingCareTasksCount,
          dueDosesCount: todaySchedules.length,
          missedOrOverdueCount: overdueSchedules.length,
          priorDayOverdueCount: overdueSchedules.filter((s) => s.scheduledDate < today).length,
          upcomingAppointmentsCount,
          lowStockCount: lowStockItems.length,
          openComplaintsCount,
          unreadNotificationsCount,
          adherenceRate: aggAdherenceRate,
          adherenceDisplay: aggAdherenceRate === null ? 'N/A' : `${aggAdherenceRate}%`,
          adherenceNumerator: aggNumerator,
          adherenceDenominator: aggDenominator,
        },
        nextMedication: futureNext,
        dueSchedules: todaySchedules,
        overdueSchedules,
        upcomingAppointments,
        upcomingCareTasks: careTasks,
        recentMedicationRecords: recentRecords.map((r) => ({
          ...r,
          effectiveStatus: getEffectiveRecordOutcome(r),
        })),
        recentActivity,
        notifications,
        lowStockItems,
      },
    });
  })
);

export default router;
