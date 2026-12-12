import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import { logActivity, notifyFamilyCareTeam } from '../services/activityService.js';
import { NotFoundError, ValidationError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// GET /api/care-tasks
router.get(
  '/care-tasks',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, status, dateFrom, dateTo } = req.query;
    let patientIds = await getAuthorizedPatientIds(req.user);

    if (patientId) {
      await assertCanAccessPatient(req.user, String(patientId));
      patientIds = [String(patientId)];
    } else if (familyId) {
      await assertCanAccessFamily(req.user, String(familyId));
      const links = await prisma.familyPatient.findMany({
        where: { familyId: String(familyId), isActive: true },
        select: { patientId: true },
      });
      const allowed = new Set(links.map((l) => l.patientId));
      patientIds = patientIds.filter((id) => allowed.has(id));
    }

    if (patientIds.length === 0) {
      return res.json({ success: true, data: { tasks: [] } });
    }

    const tasks = await prisma.careTask.findMany({
      where: {
        patientId: { in: patientIds },
        ...(status ? { status: String(status) } : {}),
        ...(dateFrom || dateTo
          ? {
              scheduledDate: {
                ...(dateFrom ? { gte: String(dateFrom) } : {}),
                ...(dateTo ? { lte: String(dateTo) } : {}),
              },
            }
          : {}),
      },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        assignedNurse: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
    });

    res.json({ success: true, data: { tasks } });
  })
);

const createTaskSchema = z.object({
  familyId: z.string().optional(),
  patientId: z.string().min(1, 'Patient is required'),
  assignedNurseUserId: z.string().optional().nullable(),
  title: z.string().trim().min(2, 'Task title is required').max(140),
  category: z.string().trim().max(60).default('General Care'),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date YYYY-MM-DD required'),
  scheduledTime: z.string().trim().max(20).optional().or(z.literal('')),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
});

// POST /api/care-tasks
router.post(
  '/care-tasks',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const parsed = createTaskSchema.parse(req.body);
    const patient = await assertCanAccessPatient(req.user, parsed.patientId);
    const familyId = parsed.familyId || patient.familyLinks[0]?.familyId;
    if (!familyId) {
      throw new ValidationError('Family ID is required for care task.');
    }
    await assertCanAccessFamily(req.user, familyId);

    const created = await prisma.$transaction(async (tx) => {
      const task = await tx.careTask.create({
        data: {
          familyId,
          patientId: patient.id,
          assignedNurseUserId:
            parsed.assignedNurseUserId || (req.user.role === 'NURSE' ? req.user.id : null),
          createdByUserId: req.user.id,
          title: parsed.title,
          category: parsed.category,
          description: parsed.description || null,
          scheduledDate: parsed.scheduledDate,
          scheduledTime: parsed.scheduledTime || '09:00',
          priority: parsed.priority,
          status: 'PENDING',
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
          assignedNurse: { select: { id: true, name: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId: patient.id,
          actionType: 'CARE_TASK_CREATED',
          entityType: 'CareTask',
          entityId: task.id,
          summary: `${req.user.name} scheduled care task "${task.title}" for ${patient.fullName}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId,
          patientId: patient.id,
          excludeUserId: req.user.id,
          type: 'CARE_TASK',
          title: 'New Care Task Scheduled',
          message: `"${task.title}" scheduled on ${task.scheduledDate} for ${patient.fullName}.`,
          relatedEntityType: 'CareTask',
          relatedEntityId: task.id,
        },
        tx
      );

      return task;
    });

    res.status(201).json({ success: true, data: { task: created } });
  })
);

// PATCH /api/care-tasks/:id
router.patch(
  '/care-tasks/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.careTask.findUnique({
      where: { id: req.params.id },
      include: { patient: true },
    });
    if (!existing) {
      throw new NotFoundError('Care task not found.');
    }
    await assertCanAccessPatient(req.user, existing.patientId);

    const schema = z.object({
      status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED']).optional(),
      title: z.string().trim().min(2).max(140).optional(),
      category: z.string().trim().max(60).optional(),
      description: z.string().trim().max(500).optional().nullable(),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      scheduledTime: z.string().trim().max(20).optional().nullable(),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
      completionNotes: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const task = await tx.careTask.update({
        where: { id: existing.id },
        data: {
          ...parsed,
          ...(parsed.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
          ...(parsed.status && parsed.status !== 'COMPLETED' ? { completedAt: null } : {}),
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
          assignedNurse: { select: { id: true, name: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: existing.familyId,
          patientId: existing.patientId,
          actionType: 'CARE_TASK_UPDATED',
          entityType: 'CareTask',
          entityId: task.id,
          summary: `${req.user.name} updated care task "${task.title}" to ${task.status}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId: existing.familyId,
          patientId: existing.patientId,
          excludeUserId: req.user.id,
          type: 'CARE_TASK',
          title: 'Care Task Updated',
          message: `"${task.title}" for ${existing.patient.fullName} is now ${task.status}.`,
          relatedEntityType: 'CareTask',
          relatedEntityId: task.id,
        },
        tx
      );

      return task;
    });

    res.json({ success: true, data: { task: updated } });
  })
);

export default router;
