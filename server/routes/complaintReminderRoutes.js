import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedFamilyIds,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import { logActivity, notifyFamilyCareTeam } from '../services/activityService.js';
import { NotFoundError, ValidationError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// GET /api/complaints
router.get(
  '/complaints',
  requireAuth,
  asyncHandler(async (req, res) => {
    const familyIds = await getAuthorizedFamilyIds(req.user);
    if (familyIds.length === 0) {
      return res.json({ success: true, data: { complaints: [] } });
    }

    const patientIds =
      req.user.role === 'PATIENT' ? await getAuthorizedPatientIds(req.user) : null;

    const complaints = await prisma.complaint.findMany({
      where: {
        familyId: { in: familyIds },
        ...(patientIds ? { patientId: { in: patientIds } } : {}),
        ...(req.query.status ? { status: String(req.query.status) } : {}),
      },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        submittedBy: { select: { id: true, name: true, role: true } },
        assignedTo: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: { complaints } });
  })
);

// POST /api/complaints
router.post(
  '/complaints',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'PATIENT'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      familyId: z.string().optional(),
      patientId: z.string().optional().nullable(),
      title: z.string().trim().min(3, 'Title is required').max(140),
      category: z
        .enum(['MEDICATION', 'CARE_QUALITY', 'SCHEDULING', 'COMMUNICATION', 'OTHER'])
        .default('CARE_QUALITY'),
      description: z.string().trim().min(5, 'Description must be at least 5 characters').max(1000),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
    });
    const parsed = schema.parse(req.body);

    const familyIds = await getAuthorizedFamilyIds(req.user);
    const familyId = parsed.familyId || familyIds[0];
    if (!familyId) {
      throw new ValidationError('Family ID is required.');
    }
    await assertCanAccessFamily(req.user, familyId);

    let patientId = parsed.patientId || null;
    if (req.user.role === 'PATIENT') {
      patientId = req.user.patientProfile?.id || null;
    } else if (patientId) {
      await assertCanAccessPatient(req.user, patientId);
    }

    const complaint = await prisma.$transaction(async (tx) => {
      const created = await tx.complaint.create({
        data: {
          familyId,
          patientId,
          submittedByUserId: req.user.id,
          title: parsed.title,
          category: parsed.category,
          description: parsed.description,
          priority: parsed.priority,
          status: 'SUBMITTED',
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
          submittedBy: { select: { id: true, name: true, role: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId,
          actionType: 'COMPLAINT_SUBMITTED',
          entityType: 'Complaint',
          entityId: created.id,
          summary: `${req.user.name} submitted complaint: "${created.title}".`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId,
          patientId,
          excludeUserId: req.user.id,
          type: 'COMPLAINT',
          title: 'New Care Complaint Submitted',
          message: `"${created.title}" (${created.category}) requires review.`,
          relatedEntityType: 'Complaint',
          relatedEntityId: created.id,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { complaint } });
  })
);

// PATCH /api/complaints/:id
router.patch(
  '/complaints/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.complaint.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new NotFoundError('Complaint not found.');
    }
    await assertCanAccessFamily(req.user, existing.familyId);

    const schema = z.object({
      status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']),
      resolutionNotes: z.string().trim().max(1000).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const item = await tx.complaint.update({
        where: { id: existing.id },
        data: {
          status: parsed.status,
          ...(parsed.resolutionNotes !== undefined
            ? { resolutionNotes: parsed.resolutionNotes }
            : {}),
          assignedToUserId: req.user.id,
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
          submittedBy: { select: { id: true, name: true, role: true } },
          assignedTo: { select: { id: true, name: true, role: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: existing.familyId,
          patientId: existing.patientId,
          actionType: 'COMPLAINT_UPDATED',
          entityType: 'Complaint',
          entityId: item.id,
          summary: `${req.user.name} updated complaint "${item.title}" status to ${item.status}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId: existing.familyId,
          patientId: existing.patientId,
          excludeUserId: req.user.id,
          type: 'COMPLAINT',
          title: 'Complaint Progress Updated',
          message: `Complaint "${item.title}" is now ${item.status}.`,
          relatedEntityType: 'Complaint',
          relatedEntityId: item.id,
        },
        tx
      );

      return item;
    });

    res.json({ success: true, data: { complaint: updated } });
  })
);

// GET /api/reminders
router.get(
  '/reminders',
  requireAuth,
  asyncHandler(async (req, res) => {
    const familyIds = await getAuthorizedFamilyIds(req.user);
    if (familyIds.length === 0) {
      return res.json({ success: true, data: { reminders: [] } });
    }

    const reminders = await prisma.reminder.findMany({
      where: {
        familyId: { in: familyIds },
        ...(req.user.role === 'PATIENT' && req.user.patientProfile
          ? { patientId: req.user.patientProfile.id }
          : {}),
      },
      include: {
        patient: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: [{ isCompleted: 'asc' }, { remindDate: 'asc' }, { remindTime: 'asc' }],
    });

    res.json({ success: true, data: { reminders } });
  })
);

// POST /api/reminders
router.post(
  '/reminders',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      familyId: z.string().optional(),
      patientId: z.string().optional().nullable(),
      title: z.string().trim().min(2).max(140),
      description: z.string().trim().max(500).optional().or(z.literal('')),
      remindDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      remindTime: z.string().trim().max(20).optional().or(z.literal('')),
      category: z.string().trim().max(50).default('GENERAL'),
    });
    const parsed = schema.parse(req.body);
    const familyIds = await getAuthorizedFamilyIds(req.user);
    const familyId = parsed.familyId || familyIds[0];
    if (!familyId) throw new ValidationError('Family ID is required.');
    await assertCanAccessFamily(req.user, familyId);
    if (parsed.patientId) await assertCanAccessPatient(req.user, parsed.patientId);

    const reminder = await prisma.reminder.create({
      data: {
        familyId,
        patientId: parsed.patientId || null,
        createdByUserId: req.user.id,
        title: parsed.title,
        description: parsed.description || null,
        remindDate: parsed.remindDate,
        remindTime: parsed.remindTime || '09:00',
        category: parsed.category,
      },
      include: {
        patient: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    res.status(201).json({ success: true, data: { reminder } });
  })
);

// PATCH /api/reminders/:id
router.patch(
  '/reminders/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.reminder.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Reminder not found.');
    await assertCanAccessFamily(req.user, existing.familyId);

    const schema = z.object({
      isCompleted: z.boolean().optional(),
      title: z.string().trim().min(2).max(140).optional(),
      description: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.reminder.update({
      where: { id: existing.id },
      data: parsed,
      include: {
        patient: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    res.json({ success: true, data: { reminder: updated } });
  })
);

export default router;
