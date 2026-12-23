import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  getAuthorizedFamilyIds,
} from '../services/authorizationService.js';
import { createNotifications, emitCareSyncForFamily, logActivity } from '../services/activityService.js';
import { isValidTimeZone } from '../utils/dates.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  asyncHandler,
} from '../utils/errors.js';

const router = express.Router();

const familyInclude = {
  user: {
    select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
  },
  familyPatients: {
    where: { isActive: true },
    include: {
      patient: true,
    },
  },
  memberships: {
    where: { isActive: true },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
  },
  nurseAssignments: {
    include: {
      nurse: {
        include: {
          user: {
            select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
          },
        },
      },
    },
    orderBy: { assignedAt: 'desc' },
  },
};

function formatFamily(family) {
  return {
    id: family.id,
    userId: family.userId,
    familyName: family.familyName,
    familyCode: family.familyCode,
    address: family.address,
    city: family.city,
    careTimezone: family.careTimezone,
    emergencyNotes: family.emergencyNotes,
    primaryContact: family.user,
    coCaregivers: (family.memberships || []).map((m) => ({
      id: m.id,
      userId: m.userId,
      relationLabel: m.relationLabel,
      joinedAt: m.joinedAt,
      name: m.user.name,
      email: m.user.email,
      phone: m.user.phone,
    })),
    createdAt: family.createdAt,
    patients: (family.familyPatients || []).map((fp) => ({
      ...fp.patient,
      medicalConditions: JSON.parse(fp.patient.medicalConditions || '[]'),
      allergies: JSON.parse(fp.patient.allergies || '[]'),
      relationship: fp.relationship,
      isPrimary: fp.isPrimary,
    })),
    nurseAssignments: (family.nurseAssignments || []).map((na) => ({
      id: na.id,
      nurseId: na.nurseId,
      familyId: na.familyId,
      status: na.status,
      shiftLabel: na.shiftLabel,
      notes: na.notes,
      assignedAt: na.assignedAt,
      endedAt: na.endedAt,
      nurse: {
        id: na.nurse.id,
        userId: na.nurse.userId,
        name: na.nurse.user.name,
        email: na.nurse.user.email,
        phone: na.nurse.user.phone,
        qualification: na.nurse.qualification,
        qualificationStatus: na.nurse.qualificationStatus,
        specialization: na.nurse.specialization,
        licenseNumber: na.nurse.licenseNumber,
        shiftPreference: na.nurse.shiftPreference,
        yearsExperience: na.nurse.yearsExperience,
        isAvailable: na.nurse.isAvailable,
      },
    })),
  };
}

// GET /api/families
router.get(
  '/families',
  requireAuth,
  asyncHandler(async (req, res) => {
    const familyIds = await getAuthorizedFamilyIds(req.user);
    if (familyIds.length === 0) {
      return res.json({ success: true, data: { families: [] } });
    }

    const families = await prisma.familyProfile.findMany({
      where: { id: { in: familyIds } },
      include: familyInclude,
      orderBy: { createdAt: 'desc' },
    });

    // If PATIENT is querying, restrict patients array inside family to ONLY themselves!
    const formatted = families.map((f) => {
      const dto = formatFamily(f);
      if (req.user.role === 'PATIENT') {
        dto.patients = dto.patients.filter((p) => p.userId === req.user.id);
      }
      return dto;
    });

    res.json({ success: true, data: { families: formatted } });
  })
);

// POST /api/families — Create/Ensure Family Profile (for Family Member if missing)
router.post(
  '/families',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      familyName: z.string().trim().min(2).max(120),
      address: z.string().trim().max(250).optional(),
      city: z.string().trim().max(80).optional(),
      emergencyNotes: z.string().trim().max(500).optional(),
    });
    const parsed = schema.parse(req.body);

    const existing = await prisma.familyProfile.findUnique({
      where: { userId: req.user.id },
    });
    if (existing) {
      throw new ConflictError('You already have a family profile configured.');
    }

    const familyCode = `FAM-${Date.now().toString(36).toUpperCase()}`;
    const family = await prisma.familyProfile.create({
      data: {
        userId: req.user.id,
        familyName: parsed.familyName,
        familyCode,
        address: parsed.address || null,
        city: parsed.city || null,
        emergencyNotes: parsed.emergencyNotes || null,
      },
      include: familyInclude,
    });

    res.status(201).json({ success: true, data: { family: formatFamily(family) } });
  })
);

// GET /api/families/:id
router.get(
  '/families/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanAccessFamily(req.user, req.params.id);
    const family = await prisma.familyProfile.findUnique({
      where: { id: req.params.id },
      include: familyInclude,
    });
    const dto = formatFamily(family);
    if (req.user.role === 'PATIENT') {
      dto.patients = dto.patients.filter((p) => p.userId === req.user.id);
    }
    res.json({ success: true, data: { family: dto } });
  })
);

// PATCH /api/families/:id
router.patch(
  '/families/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    await assertCanAccessFamily(req.user, req.params.id);

    const schema = z.object({
      familyName: z.string().trim().min(2).max(120).optional(),
      address: z.string().trim().max(250).optional().nullable(),
      city: z.string().trim().max(80).optional().nullable(),
      careTimezone: z
        .string()
        .refine((v) => isValidTimeZone(v), 'Invalid IANA care timezone')
        .optional(),
      emergencyNotes: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.familyProfile.update({
      where: { id: req.params.id },
      data: parsed,
      include: familyInclude,
    });

    res.json({ success: true, data: { family: formatFamily(updated) } });
  })
);

// GET /api/nurses — Directory of registered nurses for care team assignment
router.get(
  '/nurses',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (_req, res) => {
    const nurses = await prisma.nurseProfile.findMany({
      include: {
        user: {
          select: { id: true, name: true, email: true, phone: true, isActive: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json({
      success: true,
      data: {
        nurses: nurses
          .filter((n) => n.user.isActive)
          .map((n) => ({
            id: n.id,
            userId: n.userId,
            name: n.user.name,
            email: n.user.email,
            phone: n.user.phone,
            qualification: n.qualification,
            qualificationStatus: n.qualificationStatus,
            specialization: n.specialization,
            licenseNumber: n.licenseNumber,
            shiftPreference: n.shiftPreference,
            yearsExperience: n.yearsExperience,
            bio: n.bio,
            isAvailable: n.isAvailable,
          })),
      },
    });
  })
);

// POST /api/families/:id/nurse-assignments — Assign a nurse to family
router.post(
  '/families/:id/nurse-assignments',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const family = await assertCanAccessFamily(req.user, req.params.id);

    const schema = z.object({
      nurseId: z.string().optional(),
      nurseEmail: z.string().email().optional(),
      shiftLabel: z.string().trim().max(60).optional(),
      notes: z.string().trim().max(300).optional(),
    });
    const parsed = schema.parse(req.body);

    let nurseProfile = null;
    if (parsed.nurseId) {
      nurseProfile = await prisma.nurseProfile.findUnique({
        where: { id: parsed.nurseId },
        include: { user: true },
      });
    } else if (parsed.nurseEmail) {
      const user = await prisma.user.findUnique({
        where: { email: parsed.nurseEmail.toLowerCase() },
        include: { nurseProfile: true },
      });
      if (user?.nurseProfile) {
        nurseProfile = { ...user.nurseProfile, user };
      }
    } else {
      throw new ValidationError('Provide nurseId or nurseEmail to assign a nurse.');
    }

    if (!nurseProfile) {
      throw new NotFoundError('Nurse profile not found.');
    }

    const existingActive = await prisma.nurseAssignment.findFirst({
      where: {
        nurseId: nurseProfile.id,
        familyId: family.id,
        status: 'ACTIVE',
      },
    });
    if (existingActive) {
      throw new ConflictError('This nurse is already actively assigned to your family.');
    }

    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.nurseAssignment.create({
        data: {
          nurseId: nurseProfile.id,
          familyId: family.id,
          assignedByUserId: req.user.id,
          status: 'ACTIVE',
          shiftLabel: parsed.shiftLabel || nurseProfile.shiftPreference || 'Day Shift',
          notes: parsed.notes || null,
        },
        include: {
          nurse: {
            include: {
              user: { select: { id: true, name: true, email: true, phone: true } },
            },
          },
        },
      });

      await createNotifications(
        [nurseProfile.userId],
        {
          type: 'ASSIGNMENT',
          title: 'New Family Assignment',
          message: `You have been assigned to ${family.familyName}.`,
          relatedEntityType: 'NurseAssignment',
          relatedEntityId: created.id,
          familyId: family.id,
          actorUserId: req.user.id,
          domain: 'assignments',
          action: 'created',
        },
        tx
      );

      await logActivity(
        {
          userId: req.user.id,
          familyId: family.id,
          actionType: 'NURSE_ASSIGNED',
          entityType: 'NurseAssignment',
          entityId: created.id,
          summary: `Assigned nurse ${nurseProfile.user.name} to ${family.familyName}.`,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { assignment } });
  })
);

// PATCH /api/families/:id/nurse-assignments/:assignmentId — Deactivate or update assignment (preserves history)
router.patch(
  '/families/:id/nurse-assignments/:assignmentId',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const family = await assertCanAccessFamily(req.user, req.params.id);

    const schema = z.object({
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      shiftLabel: z.string().trim().max(60).optional(),
      notes: z.string().trim().max(300).optional(),
    });
    const parsed = schema.parse(req.body);

    const existing = await prisma.nurseAssignment.findFirst({
      where: { id: req.params.assignmentId, familyId: family.id },
      include: { nurse: { include: { user: true } } },
    });
    if (!existing) {
      throw new NotFoundError('Nurse assignment not found.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.nurseAssignment.update({
        where: { id: existing.id },
        data: {
          ...(parsed.status ? { status: parsed.status } : {}),
          ...(parsed.status === 'INACTIVE' ? { endedAt: new Date() } : {}),
          ...(parsed.status === 'ACTIVE' ? { endedAt: null } : {}),
          ...(parsed.shiftLabel !== undefined ? { shiftLabel: parsed.shiftLabel } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: family.id,
          actionType:
            parsed.status === 'INACTIVE' ? 'NURSE_UNASSIGNED' : 'NURSE_ASSIGNMENT_UPDATED',
          entityType: 'NurseAssignment',
          entityId: record.id,
          summary: `Updated assignment for ${existing.nurse.user.name} (${record.status}).`,
        },
        tx
      );

      await createNotifications(
        [existing.nurse.userId],
        {
          type: 'ASSIGNMENT',
          title:
            parsed.status === 'INACTIVE'
              ? 'Family Assignment Ended'
              : 'Family Assignment Updated',
          message: `Your assignment with ${family.familyName} is now ${record.status}.`,
          relatedEntityType: 'NurseAssignment',
          relatedEntityId: record.id,
          familyId: family.id,
          actorUserId: req.user.id,
          domain: 'assignments',
          action: 'updated',
        },
        tx
      );

      return record;
    });

    await emitCareSyncForFamily({
      familyId: family.id,
      actorUserId: req.user.id,
      domain: 'assignments',
      action: 'updated',
      entityId: updated.id,
    });

    res.json({ success: true, data: { assignment: updated } });
  })
);

// GET /api/nurse/assignments — Nurse views their assigned families & assignment history
router.get(
  '/nurse/assignments',
  requireAuth,
  requireRole('NURSE'),
  asyncHandler(async (req, res) => {
    const nurseProfile = req.user.nurseProfile;
    if (!nurseProfile) {
      return res.json({ success: true, data: { assignments: [] } });
    }

    const assignments = await prisma.nurseAssignment.findMany({
      where: { nurseId: nurseProfile.id },
      include: {
        family: {
          include: familyInclude,
        },
      },
      orderBy: { assignedAt: 'desc' },
    });

    res.json({
      success: true,
      data: {
        assignments: assignments.map((a) => ({
          id: a.id,
          status: a.status,
          shiftLabel: a.shiftLabel,
          notes: a.notes,
          assignedAt: a.assignedAt,
          endedAt: a.endedAt,
          family: formatFamily(a.family),
        })),
      },
    });
  })
);

export default router;
