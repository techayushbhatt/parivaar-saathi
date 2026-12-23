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
import { logActivity } from '../services/activityService.js';
import { computePatientAdherence, getEffectiveRecordOutcome } from '../services/adherenceService.js';
import { resolveValidTimeZone } from '../utils/dates.js';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
  asyncHandler,
} from '../utils/errors.js';

const router = express.Router();

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (!val || typeof val !== 'string') return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

function formatPatient(patient) {
  return {
    id: patient.id,
    userId: patient.userId,
    fullName: patient.fullName,
    dateOfBirth: patient.dateOfBirth,
    gender: patient.gender,
    bloodGroup: patient.bloodGroup,
    contactNumber: patient.contactNumber,
    medicalConditions: parseJsonArray(patient.medicalConditions),
    allergies: parseJsonArray(patient.allergies),
    emergencyContactName: patient.emergencyContactName,
    emergencyContactRelation: patient.emergencyContactRelation,
    emergencyContactPhone: patient.emergencyContactPhone,
    primaryDoctorName: patient.primaryDoctorName,
    primaryDoctorClinic: patient.primaryDoctorClinic,
    primaryDoctorPhone: patient.primaryDoctorPhone,
    notes: patient.notes,
    isActive: patient.isActive,
    createdAt: patient.createdAt,
    updatedAt: patient.updatedAt,
    families: (patient.familyLinks || []).map((fl) => ({
      familyId: fl.familyId,
      relationship: fl.relationship,
      isPrimary: fl.isPrimary,
      familyName: fl.family?.familyName,
    })),
  };
}

const createPatientSchema = z.object({
  familyId: z.string().optional(),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  relationship: z.string().trim().min(1, 'Relationship is required').max(60),
  dateOfBirth: z.string().trim().min(4, 'Date of birth is required').max(30),
  gender: z.string().trim().min(1, 'Please select patient gender').max(30),
  bloodGroup: z.string().trim().min(1, 'Please select blood group or Unknown').max(30),
  contactNumber: z.string().trim().max(30).optional().or(z.literal('')),
  medicalConditions: z.union([z.array(z.string()), z.string()]).optional(),
  allergies: z.union([z.array(z.string()), z.string()]).optional(),
  emergencyContactName: z.string().trim().max(120).optional().or(z.literal('')),
  emergencyContactRelation: z.string().trim().max(60).optional().or(z.literal('')),
  emergencyContactPhone: z.string().trim().max(30).optional().or(z.literal('')),
  primaryDoctorName: z.string().trim().max(120).optional().or(z.literal('')),
  primaryDoctorClinic: z.string().trim().max(160).optional().or(z.literal('')),
  primaryDoctorPhone: z.string().trim().max(30).optional().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
});

// GET /api/patients
router.get(
  '/patients',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, search } = req.query;
    let patientIds = await getAuthorizedPatientIds(req.user);

    if (familyId) {
      await assertCanAccessFamily(req.user, String(familyId));
      const familyLinks = await prisma.familyPatient.findMany({
        where: { familyId: String(familyId), isActive: true },
        select: { patientId: true },
      });
      const famPatIds = new Set(familyLinks.map((l) => l.patientId));
      patientIds = patientIds.filter((id) => famPatIds.has(id));
    }

    if (patientIds.length === 0) {
      return res.json({ success: true, data: { patients: [] } });
    }

    const patients = await prisma.patientProfile.findMany({
      where: {
        id: { in: patientIds },
        isActive: true,
        ...(search
          ? {
              fullName: {
                contains: String(search),
              },
            }
          : {}),
      },
      include: {
        familyLinks: {
          where: { isActive: true },
          include: { family: { select: { id: true, familyName: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: {
        patients: patients.map(formatPatient),
      },
    });
  })
);

// POST /api/patients — Family Member adds a patient
router.post(
  '/patients',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const parsed = createPatientSchema.parse(req.body);
    const targetFamilyId = parsed.familyId || req.user.familyProfile?.id;
    if (!targetFamilyId) {
      throw new ValidationError('No family profile found for this user.');
    }

    await assertCanAccessFamily(req.user, targetFamilyId);

    const conditions = parseJsonArray(parsed.medicalConditions);
    const allergies = parseJsonArray(parsed.allergies);

    const created = await prisma.$transaction(async (tx) => {
      const patient = await tx.patientProfile.create({
        data: {
          fullName: parsed.fullName,
          dateOfBirth: parsed.dateOfBirth,
          gender: parsed.gender,
          bloodGroup: parsed.bloodGroup,
          contactNumber: parsed.contactNumber || null,
          medicalConditions: JSON.stringify(conditions),
          allergies: JSON.stringify(allergies),
          emergencyContactName: parsed.emergencyContactName || req.user.name,
          emergencyContactRelation: parsed.emergencyContactRelation || parsed.relationship,
          emergencyContactPhone: parsed.emergencyContactPhone || req.user.phone || null,
          primaryDoctorName: parsed.primaryDoctorName || null,
          primaryDoctorClinic: parsed.primaryDoctorClinic || null,
          primaryDoctorPhone: parsed.primaryDoctorPhone || null,
          notes: parsed.notes || null,
        },
      });

      await tx.familyPatient.create({
        data: {
          familyId: targetFamilyId,
          patientId: patient.id,
          relationship: parsed.relationship,
          isPrimary: true,
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: targetFamilyId,
          patientId: patient.id,
          actionType: 'PATIENT_CREATED',
          entityType: 'PatientProfile',
          entityId: patient.id,
          summary: `Added family patient ${patient.fullName} (${parsed.relationship}).`,
        },
        tx
      );

      return tx.patientProfile.findUnique({
        where: { id: patient.id },
        include: {
          familyLinks: {
            where: { isActive: true },
            include: { family: { select: { id: true, familyName: true } } },
          },
        },
      });
    });

    res.status(201).json({
      success: true,
      data: {
        patient: formatPatient(created),
      },
    });
  })
);

// GET /api/patients/:id — Full 7-section Patient Profile view
router.get(
  '/patients/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanAccessPatient(req.user, req.params.id);

    const patient = await prisma.patientProfile.findUnique({
      where: { id: req.params.id },
      include: {
        familyLinks: {
          where: { isActive: true },
          include: {
            family: {
              include: {
                user: { select: { id: true, name: true, email: true, phone: true } },
                nurseAssignments: {
                  include: {
                    nurse: {
                      include: {
                        user: { select: { id: true, name: true, email: true, phone: true } },
                      },
                    },
                  },
                  orderBy: { assignedAt: 'desc' },
                },
              },
            },
          },
        },
        medications: {
          orderBy: { createdAt: 'desc' },
          include: {
            schedules: { orderBy: [{ scheduledDate: 'desc' }, { scheduledTime: 'asc' }], take: 15 },
          },
        },
        medicationRecords: {
          orderBy: { recordedAt: 'desc' },
          take: 25,
          include: {
            medication: { select: { id: true, name: true, dosage: true } },
            nurse: { select: { id: true, name: true } },
            attachments: {
              select: {
                id: true,
                fileName: true,
                originalName: true,
                mimeType: true,
                fileSize: true,
                createdAt: true,
              },
            },
            audits: { include: { actor: { select: { id: true, name: true, role: true } } } },
          },
        },
        vitals: {
          orderBy: { recordedAt: 'desc' },
          take: 30,
          include: { recordedBy: { select: { id: true, name: true, role: true } } },
        },
        appointments: { orderBy: [{ appointmentDate: 'desc' }, { appointmentTime: 'asc' }] },
        careTasks: {
          orderBy: [{ scheduledDate: 'desc' }, { scheduledTime: 'asc' }],
          include: { assignedNurse: { select: { id: true, name: true } } },
        },
        activityLogs: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { user: { select: { id: true, name: true, role: true } } },
        },
      },
    });

    if (!patient) {
      throw new NotFoundError('Patient not found');
    }

    const invitations = await prisma.invitation.findMany({
      where: { patientId: patient.id, acceptedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    const authorizedFamilyIds = await getAuthorizedFamilyIds(req.user);
    const visibleFamilyLinks = patient.familyLinks.filter((fl) =>
      authorizedFamilyIds.includes(fl.familyId)
    );

    const careTeam = visibleFamilyLinks.flatMap((fl) =>
      (fl.family?.nurseAssignments || []).map((na) => ({
        assignmentId: na.id,
        familyId: fl.familyId,
        familyName: fl.family.familyName,
        status: na.status,
        shiftLabel: na.shiftLabel,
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
        },
      }))
    );

    const period = req.query.period ? String(req.query.period) : '30d';
    const tz = resolveValidTimeZone(
      req.user?.preferences?.timezone || visibleFamilyLinks[0]?.family?.careTimezone
    );
    const adherenceSummary = await computePatientAdherence(patient.id, { period, timeZone: tz });

    res.json({
      success: true,
      data: {
        patient: {
          ...formatPatient(patient),
          pendingInvitation: invitations[0]
            ? {
                email: invitations[0].email,
                code: invitations[0].code,
                expiresAt: invitations[0].expiresAt,
              }
            : null,
          medications: patient.medications.map((m) => ({
            ...m,
            scheduledTimes: parseJsonArray(m.scheduledTimes),
          })),
          medicationRecords: patient.medicationRecords.map((r) => ({
            ...r,
            effectiveStatus: getEffectiveRecordOutcome(r),
          })),
          adherenceSummary,
          appointments: patient.appointments,
          careTasks: patient.careTasks,
          vitals: patient.vitals,
          activityLogs: patient.activityLogs,
          careTeam,
        },
      },
    });
  })
);

// PATCH /api/patients/:id
router.patch(
  '/patients/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const patient = await assertCanAccessPatient(req.user, req.params.id);

    if (req.user.role === 'NURSE') {
      throw new ForbiddenError('Nurses cannot modify patient demographic or medical profile fields.');
    }

    if (req.user.role === 'PATIENT') {
      const patientSelfSchema = z.object({
        contactNumber: z.string().trim().max(30).optional().nullable(),
        emergencyContactName: z.string().trim().max(120).optional().nullable(),
        emergencyContactRelation: z.string().trim().max(60).optional().nullable(),
        emergencyContactPhone: z.string().trim().max(30).optional().nullable(),
      });
      const parsed = patientSelfSchema.parse(req.body);
      const updated = await prisma.patientProfile.update({
        where: { id: patient.id },
        data: parsed,
        include: {
          familyLinks: {
            where: { isActive: true },
            include: { family: { select: { id: true, familyName: true } } },
          },
        },
      });
      return res.json({ success: true, data: { patient: formatPatient(updated) } });
    }

    // FAMILY_MEMBER update
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      dateOfBirth: z.string().trim().max(30).optional(),
      gender: z.string().trim().max(30).optional(),
      bloodGroup: z.string().trim().max(30).optional(),
      contactNumber: z.string().trim().max(30).optional().nullable(),
      medicalConditions: z.union([z.array(z.string()), z.string()]).optional(),
      allergies: z.union([z.array(z.string()), z.string()]).optional(),
      emergencyContactName: z.string().trim().max(120).optional().nullable(),
      emergencyContactRelation: z.string().trim().max(60).optional().nullable(),
      emergencyContactPhone: z.string().trim().max(30).optional().nullable(),
      primaryDoctorName: z.string().trim().max(120).optional().nullable(),
      primaryDoctorClinic: z.string().trim().max(160).optional().nullable(),
      primaryDoctorPhone: z.string().trim().max(30).optional().nullable(),
      notes: z.string().trim().max(1000).optional().nullable(),
      relationship: z.string().trim().max(60).optional(),
    });
    const parsed = schema.parse(req.body);

    const updateData = { ...parsed };
    delete updateData.relationship;
    if (parsed.medicalConditions !== undefined) {
      updateData.medicalConditions = JSON.stringify(parseJsonArray(parsed.medicalConditions));
    }
    if (parsed.allergies !== undefined) {
      updateData.allergies = JSON.stringify(parseJsonArray(parsed.allergies));
    }

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.patientProfile.update({
        where: { id: patient.id },
        data: updateData,
      });

      if (parsed.relationship && req.user.familyProfile?.id) {
        await tx.familyPatient.updateMany({
          where: { familyId: req.user.familyProfile.id, patientId: patient.id },
          data: { relationship: parsed.relationship },
        });
      }

      await logActivity(
        {
          userId: req.user.id,
          familyId: req.user.familyProfile?.id || null,
          patientId: patient.id,
          actionType: 'PATIENT_UPDATED',
          entityType: 'PatientProfile',
          entityId: patient.id,
          summary: `Updated patient profile for ${p.fullName}.`,
        },
        tx
      );

      return tx.patientProfile.findUnique({
        where: { id: patient.id },
        include: {
          familyLinks: {
            where: { isActive: true },
            include: { family: { select: { id: true, familyName: true } } },
          },
        },
      });
    });

    res.json({ success: true, data: { patient: formatPatient(updated) } });
  })
);

export default router;
