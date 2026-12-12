import express from 'express';
import prisma from '../db/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedFamilyIds,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import { getTodayDateString } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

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
    res.json({ success: true, message: 'All notifications marked as read.' });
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

// GET /api/dashboard — Role-specific live summary
router.get(
  '/dashboard',
  requireAuth,
  asyncHandler(async (req, res) => {
    const today = getTodayDateString();
    const nowTime = new Date().toTimeString().slice(0, 5);
    const familyIds = await getAuthorizedFamilyIds(req.user);
    const patientIds = await getAuthorizedPatientIds(req.user);

    const [
      schedules,
      recentRecords,
      upcomingAppointments,
      careTasks,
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
              scheduledDate: { gte: today },
            },
            include: {
              medication: { select: { id: true, name: true, dosage: true, timingInstruction: true } },
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true } },
            },
            orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
            take: 25,
          })
        : [],
      patientIds.length
        ? prisma.medicationRecord.findMany({
            where: { patientId: { in: patientIds } },
            include: {
              medication: { select: { id: true, name: true, dosage: true } },
              patient: { select: { id: true, fullName: true } },
              family: { select: { id: true, familyName: true } },
              nurse: { select: { id: true, name: true } },
              attachments: { select: { id: true } },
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

    const todayPendingSchedules = schedules.filter(
      (s) => s.status === 'PENDING' && s.scheduledDate === today
    );
    const overdueSchedules = todayPendingSchedules.filter((s) => s.scheduledTime < nowTime);
    const lowStockItems = inventoryItems.filter(
      (i) => i.currentStock <= i.lowStockThreshold
    );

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
        stats: {
          assignedFamiliesCount: familyIds.length,
          patientsCount: patientIds.length,
          upcomingCareTasksCount: careTasks.length,
          dueDosesCount: todayPendingSchedules.length,
          missedOrOverdueCount: overdueSchedules.length,
          upcomingAppointmentsCount: upcomingAppointments.length,
          lowStockCount: lowStockItems.length,
          openComplaintsCount,
          unreadNotificationsCount,
        },
        nextMedication: todayPendingSchedules[0] || schedules[0] || null,
        dueSchedules: todayPendingSchedules,
        overdueSchedules,
        upcomingAppointments,
        upcomingCareTasks: careTasks,
        recentMedicationRecords: recentRecords,
        recentActivity,
        notifications,
        lowStockItems,
      },
    });
  })
);

export default router;
