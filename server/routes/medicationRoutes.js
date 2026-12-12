import fs from 'fs';
import path from 'path';
import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { deleteUploadedFileSafe, uploadPhoto } from '../middleware/upload.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedFamilyIds,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import { logActivity, notifyFamilyCareTeam } from '../services/activityService.js';
import {
  combineDateAndTime,
  getRelativeDateString,
  getTimeLabel,
  getTodayDateString,
} from '../utils/dates.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  asyncHandler,
} from '../utils/errors.js';

const router = express.Router();

function parseTimes(val) {
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatMedication(med) {
  return {
    ...med,
    scheduledTimes: parseTimes(med.scheduledTimes),
  };
}

// GET /api/medications — List all medications & schedules across authorized patients
router.get(
  '/medications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, activeOnly } = req.query;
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
      return res.json({ success: true, data: { medications: [], schedules: [] } });
    }

    const medications = await prisma.medication.findMany({
      where: {
        patientId: { in: patientIds },
        ...(activeOnly === 'true' ? { isActive: true } : {}),
      },
      include: {
        patient: { select: { id: true, fullName: true } },
        family: { select: { id: true, familyName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const today = getTodayDateString();
    const schedules = await prisma.medicationSchedule.findMany({
      where: {
        patientId: { in: patientIds },
        isActive: true,
        scheduledDate: { gte: getRelativeDateString(-1), lte: getRelativeDateString(3) },
      },
      include: {
        medication: {
          select: {
            id: true,
            name: true,
            dosage: true,
            form: true,
            timingInstruction: true,
            prescribedBy: true,
            isActive: true,
          },
        },
        patient: { select: { id: true, fullName: true } },
        family: { select: { id: true, familyName: true } },
        records: {
          select: {
            id: true,
            administrationStatus: true,
            proofStatus: true,
            recordedAt: true,
          },
          take: 1,
        },
      },
      orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
    });

    const nowTime = new Date().toTimeString().slice(0, 5);
    const enrichedSchedules = schedules.map((s) => {
      const isOverdue =
        s.status === 'PENDING' &&
        (s.scheduledDate < today || (s.scheduledDate === today && s.scheduledTime < nowTime));
      return {
        ...s,
        isOverdue,
        latestRecord: s.records?.[0] || null,
      };
    });

    res.json({
      success: true,
      data: {
        medications: medications.map(formatMedication),
        schedules: enrichedSchedules,
      },
    });
  })
);

// GET /api/patients/:id/medications
router.get(
  '/patients/:id/medications',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanAccessPatient(req.user, req.params.id);

    const medications = await prisma.medication.findMany({
      where: { patientId: req.params.id },
      include: {
        schedules: {
          orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: {
        medications: medications.map(formatMedication),
      },
    });
  })
);

const createMedicationSchema = z.object({
  familyId: z.string().optional(),
  name: z.string().trim().min(2, 'Medicine name is required').max(120),
  dosage: z.string().trim().min(1, 'Dosage is required').max(60),
  form: z.string().trim().max(40).default('Tablet'),
  frequency: z.string().trim().min(1, 'Frequency is required').max(60),
  scheduledTimes: z
    .array(z.string().regex(/^\d{2}:\d{2}$/, 'Times must use HH:mm format'))
    .min(1, 'At least one scheduled time is required'),
  timingInstruction: z.string().trim().max(80).optional().or(z.literal('')),
  prescribedBy: z.string().trim().max(120).optional().or(z.literal('')),
  prescriptionRef: z.string().trim().max(120).optional().or(z.literal('')),
  startDate: z.string().trim().max(30).optional().or(z.literal('')),
  endDate: z.string().trim().max(30).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

// POST /api/patients/:id/medications — ONLY Family Member (never Nurse or Patient!)
router.post(
  '/patients/:id/medications',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const patient = await assertCanAccessPatient(req.user, req.params.id);
    const parsed = createMedicationSchema.parse(req.body);

    const familyId =
      parsed.familyId ||
      req.user.familyProfile?.id ||
      patient.familyLinks[0]?.familyId;

    if (!familyId) {
      throw new ValidationError('Family ID is required to create medication.');
    }
    await assertCanAccessFamily(req.user, familyId);

    const result = await prisma.$transaction(async (tx) => {
      const medication = await tx.medication.create({
        data: {
          patientId: patient.id,
          familyId,
          name: parsed.name,
          dosage: parsed.dosage,
          form: parsed.form || 'Tablet',
          frequency: parsed.frequency,
          scheduledTimes: JSON.stringify(parsed.scheduledTimes),
          timingInstruction: parsed.timingInstruction || 'After Food',
          prescribedBy: parsed.prescribedBy || patient.primaryDoctorName || null,
          prescriptionRef: parsed.prescriptionRef || null,
          startDate: parsed.startDate || getTodayDateString(),
          endDate: parsed.endDate || null,
          notes: parsed.notes || null,
          createdByUserId: req.user.id,
        },
      });

      // Generate schedule slots for today and next 2 days
      const scheduleDates = [0, 1, 2].map((offset) => getRelativeDateString(offset));
      const schedulesCreated = [];
      for (const dateStr of scheduleDates) {
        for (const timeStr of parsed.scheduledTimes) {
          const schedule = await tx.medicationSchedule.create({
            data: {
              medicationId: medication.id,
              patientId: patient.id,
              familyId,
              scheduledDate: dateStr,
              scheduledTime: timeStr,
              label: getTimeLabel(timeStr),
              status: 'PENDING',
            },
          });
          schedulesCreated.push(schedule);
        }
      }

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId: patient.id,
          actionType: 'MEDICATION_CREATED',
          entityType: 'Medication',
          entityId: medication.id,
          summary: `Added prescription ${medication.name} (${medication.dosage}) for ${patient.fullName}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId,
          patientId: patient.id,
          excludeUserId: req.user.id,
          type: 'MEDICATION_DUE',
          title: 'New Prescribed Medication Added',
          message: `${medication.name} (${medication.dosage}) scheduled for ${patient.fullName}.`,
          relatedEntityType: 'Medication',
          relatedEntityId: medication.id,
        },
        tx
      );

      return { medication, schedules: schedulesCreated };
    });

    res.status(201).json({
      success: true,
      data: {
        medication: formatMedication(result.medication),
        schedules: result.schedules,
      },
    });
  })
);

// PATCH /api/medications/:id — ONLY Family Member can edit/discontinue prescription info
router.patch(
  '/medications/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.medication.findUnique({
      where: { id: req.params.id },
      include: { patient: true },
    });
    if (!existing) {
      throw new NotFoundError('Medication not found');
    }
    await assertCanAccessFamily(req.user, existing.familyId);

    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      dosage: z.string().trim().min(1).max(60).optional(),
      form: z.string().trim().max(40).optional(),
      frequency: z.string().trim().min(1).max(60).optional(),
      scheduledTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1).optional(),
      timingInstruction: z.string().trim().max(80).optional().nullable(),
      prescribedBy: z.string().trim().max(120).optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const med = await tx.medication.update({
        where: { id: existing.id },
        data: {
          ...parsed,
          ...(parsed.scheduledTimes
            ? { scheduledTimes: JSON.stringify(parsed.scheduledTimes) }
            : {}),
        },
      });

      if (parsed.isActive === false) {
        await tx.medicationSchedule.updateMany({
          where: { medicationId: med.id, status: 'PENDING' },
          data: { isActive: false },
        });
      }

      await logActivity(
        {
          userId: req.user.id,
          familyId: existing.familyId,
          patientId: existing.patientId,
          actionType: parsed.isActive === false ? 'MEDICATION_DISCONTINUED' : 'MEDICATION_UPDATED',
          entityType: 'Medication',
          entityId: med.id,
          summary: `${parsed.isActive === false ? 'Discontinued' : 'Updated'} ${med.name} (${med.dosage}) for ${existing.patient.fullName}.`,
        },
        tx
      );

      return med;
    });

    res.json({ success: true, data: { medication: formatMedication(updated) } });
  })
);

// GET /api/medication-records — Proof History
router.get(
  '/medication-records',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, proofStatus, administrationStatus, dateFrom, dateTo } = req.query;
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
      return res.json({ success: true, data: { records: [] } });
    }

    const where = {
      patientId: { in: patientIds },
      ...(proofStatus ? { proofStatus: String(proofStatus) } : {}),
      ...(administrationStatus ? { administrationStatus: String(administrationStatus) } : {}),
      ...(dateFrom || dateTo
        ? {
            recordedAt: {
              ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00`) } : {}),
              ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59`) } : {}),
            },
          }
        : {}),
    };

    const records = await prisma.medicationRecord.findMany({
      where,
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        medication: { select: { id: true, name: true, dosage: true, form: true, timingInstruction: true } },
        nurse: { select: { id: true, name: true, email: true } },
        schedule: { select: { id: true, scheduledDate: true, scheduledTime: true, label: true } },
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
        audits: {
          include: {
            actor: { select: { id: true, name: true, role: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { recordedAt: 'desc' },
    });

    res.json({ success: true, data: { records } });
  })
);

const recordMedicationSchema = z.object({
  scheduleId: z.string().optional().or(z.literal('')),
  medicationId: z.string().min(1, 'Medication is required'),
  patientId: z.string().min(1, 'Patient is required'),
  familyId: z.string().optional().or(z.literal('')),
  scheduledAt: z.string().optional(),
  administrationStatus: z.enum(['GIVEN', 'NOT_GIVEN']),
  reasonIfNotGiven: z.string().trim().max(400).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

// POST /api/medication-records — Nurse records Given or Not Given (with optional supporting photo)
router.post(
  '/medication-records',
  requireAuth,
  requireRole('NURSE'),
  uploadPhoto.single('photo'),
  asyncHandler(async (req, res) => {
    try {
      const parsed = recordMedicationSchema.parse(req.body);

      if (
        parsed.administrationStatus === 'NOT_GIVEN' &&
        (!parsed.reasonIfNotGiven || parsed.reasonIfNotGiven.trim().length < 2)
      ) {
        throw new ValidationError('A reason is required when marking a medication as Not Given.');
      }

      if (req.file && req.file.size === 0) {
        throw new ValidationError('Uploaded photo file is empty.');
      }

      const patient = await assertCanAccessPatient(req.user, parsed.patientId);
      const medication = await prisma.medication.findUnique({
        where: { id: parsed.medicationId },
      });
      if (!medication || medication.patientId !== patient.id) {
        throw new NotFoundError('Medication does not match the selected patient.');
      }

      await assertCanAccessFamily(req.user, medication.familyId);

      let schedule = null;
      if (parsed.scheduleId) {
        schedule = await prisma.medicationSchedule.findUnique({
          where: { id: parsed.scheduleId },
          include: { records: true },
        });
        if (!schedule || schedule.medicationId !== medication.id) {
          throw new NotFoundError('Medication schedule slot not found.');
        }
        if (schedule.records && schedule.records.length > 0) {
          throw new ConflictError(
            'This scheduled dose has already been recorded. Submit an audit correction if an amendment is needed.'
          );
        }
      }

      const scheduledAt = schedule
        ? combineDateAndTime(schedule.scheduledDate, schedule.scheduledTime)
        : parsed.scheduledAt
        ? new Date(parsed.scheduledAt)
        : new Date();

      const proofStatus = req.file ? 'PHOTO_CAPTURED' : 'REPORTED_NO_PHOTO';

      const createdRecord = await prisma.$transaction(async (tx) => {
        const record = await tx.medicationRecord.create({
          data: {
            scheduleId: schedule ? schedule.id : null,
            medicationId: medication.id,
            patientId: patient.id,
            familyId: medication.familyId,
            nurseUserId: req.user.id,
            scheduledAt,
            administrationStatus: parsed.administrationStatus,
            reasonIfNotGiven:
              parsed.administrationStatus === 'NOT_GIVEN' ? parsed.reasonIfNotGiven.trim() : null,
            notes: parsed.notes || null,
            proofStatus,
          },
        });

        if (schedule) {
          await tx.medicationSchedule.update({
            where: { id: schedule.id },
            data: { status: parsed.administrationStatus },
          });
        }

        if (req.file) {
          await tx.recordAttachment.create({
            data: {
              medicationRecordId: record.id,
              fileName: req.file.filename,
              originalName: req.file.originalname,
              mimeType: req.file.mimetype,
              fileSize: req.file.size,
              storagePath: req.file.path,
              uploadedByUserId: req.user.id,
            },
          });
        }

        await tx.recordAudit.create({
          data: {
            medicationRecordId: record.id,
            actorUserId: req.user.id,
            actionType: 'CREATED',
            correctedStatus: parsed.administrationStatus,
            correctedReason:
              parsed.administrationStatus === 'NOT_GIVEN' ? parsed.reasonIfNotGiven.trim() : null,
            correctedNotes: parsed.notes || null,
            reason: 'Initial medication administration record submitted.',
          },
        });

        await logActivity(
          {
            userId: req.user.id,
            familyId: medication.familyId,
            patientId: patient.id,
            actionType:
              parsed.administrationStatus === 'GIVEN'
                ? 'MEDICATION_GIVEN'
                : 'MEDICATION_NOT_GIVEN',
            entityType: 'MedicationRecord',
            entityId: record.id,
            summary: `${req.user.name} recorded ${medication.name} (${medication.dosage}) as ${
              parsed.administrationStatus === 'GIVEN' ? 'Given' : 'Not Given'
            } for ${patient.fullName}.`,
          },
          tx
        );

        await notifyFamilyCareTeam(
          {
            familyId: medication.familyId,
            patientId: patient.id,
            excludeUserId: req.user.id,
            type: 'MEDICATION_RECORDED',
            title:
              parsed.administrationStatus === 'GIVEN'
                ? 'Medication Dose Recorded'
                : 'Medication Dose Not Given',
            message: `${req.user.name} recorded ${medication.name} (${medication.dosage}) as ${
              parsed.administrationStatus === 'GIVEN' ? 'Given' : 'Not Given'
            } for ${patient.fullName}.`,
            relatedEntityType: 'MedicationRecord',
            relatedEntityId: record.id,
          },
          tx
        );

        return tx.medicationRecord.findUnique({
          where: { id: record.id },
          include: {
            family: { select: { id: true, familyName: true } },
            patient: { select: { id: true, fullName: true } },
            medication: { select: { id: true, name: true, dosage: true } },
            nurse: { select: { id: true, name: true } },
            attachments: true,
            audits: { include: { actor: { select: { id: true, name: true, role: true } } } },
          },
        });
      });

      res.status(201).json({ success: true, data: { record: createdRecord } });
    } catch (err) {
      if (req.file?.path) {
        deleteUploadedFileSafe(req.file.path);
      }
      throw err;
    }
  })
);

// GET /api/medication-records/:id
router.get(
  '/medication-records/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const record = await prisma.medicationRecord.findUnique({
      where: { id: req.params.id },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        medication: { select: { id: true, name: true, dosage: true, form: true } },
        nurse: { select: { id: true, name: true } },
        attachments: true,
        audits: {
          include: { actor: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!record) {
      throw new NotFoundError('Medication record not found.');
    }

    await assertCanAccessPatient(req.user, record.patientId);
    res.json({ success: true, data: { record } });
  })
);

// POST /api/medication-records/:id/corrections — Append immutable audit correction event
router.post(
  '/medication-records/:id/corrections',
  requireAuth,
  requireRole('NURSE', 'FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const record = await prisma.medicationRecord.findUnique({
      where: { id: req.params.id },
      include: { medication: true, patient: true },
    });
    if (!record) {
      throw new NotFoundError('Medication record not found.');
    }
    await assertCanAccessPatient(req.user, record.patientId);

    const schema = z.object({
      actionType: z.enum(['CORRECTION', 'STATUS_REVIEW']).default('CORRECTION'),
      correctedStatus: z.enum(['GIVEN', 'NOT_GIVEN']).optional(),
      correctedReason: z.string().trim().max(400).optional().nullable(),
      correctedNotes: z.string().trim().max(500).optional().nullable(),
      reason: z.string().trim().min(3, 'Audit reason is required').max(400),
      proofStatus: z.enum(['PHOTO_CAPTURED', 'REPORTED_NO_PHOTO', 'NEEDS_REVIEW']).optional(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const audit = await tx.recordAudit.create({
        data: {
          medicationRecordId: record.id,
          actorUserId: req.user.id,
          actionType: parsed.actionType,
          correctedStatus: parsed.correctedStatus || null,
          correctedReason: parsed.correctedReason || null,
          correctedNotes: parsed.correctedNotes || null,
          reason: parsed.reason,
        },
        include: {
          actor: { select: { id: true, name: true, role: true } },
        },
      });

      const nextProofStatus =
        parsed.proofStatus ||
        (parsed.actionType === 'CORRECTION' ? 'NEEDS_REVIEW' : record.proofStatus);

      await tx.medicationRecord.update({
        where: { id: record.id },
        data: {
          // NOTE: Original administrationStatus, recordedAt, nurseUserId, reasonIfNotGiven are NEVER overwritten!
          proofStatus: nextProofStatus,
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: record.familyId,
          patientId: record.patientId,
          actionType: 'MEDICATION_RECORD_AUDIT',
          entityType: 'MedicationRecord',
          entityId: record.id,
          summary: `${req.user.name} logged an audit ${parsed.actionType.toLowerCase()} on ${record.medication.name} for ${record.patient.fullName}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId: record.familyId,
          patientId: record.patientId,
          excludeUserId: req.user.id,
          type: 'MEDICATION_RECORDED',
          title: 'Medication Record Audit Event',
          message: `${req.user.name} added an audit note (${parsed.actionType}) on ${record.medication.name} for ${record.patient.fullName}.`,
          relatedEntityType: 'MedicationRecord',
          relatedEntityId: record.id,
        },
        tx
      );

      return audit;
    });

    res.status(201).json({ success: true, data: { audit: updated } });
  })
);

// GET /api/attachments/:id — Protected image retrieval (never publicly exposed!)
router.get(
  '/attachments/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const attachment = await prisma.recordAttachment.findUnique({
      where: { id: req.params.id },
      include: {
        medicationRecord: {
          select: { id: true, patientId: true, familyId: true },
        },
      },
    });

    if (!attachment) {
      throw new NotFoundError('Attachment not found.');
    }

    await assertCanAccessPatient(req.user, attachment.medicationRecord.patientId);

    const filePath = path.resolve(attachment.storagePath);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundError('Attachment file missing on server storage.');
    }

    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(filePath);
  })
);

export default router;
