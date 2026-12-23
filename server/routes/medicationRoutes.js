import fs from 'fs';
import path from 'path';
import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { deleteUploadedFileSafe, uploadPhoto } from '../middleware/upload.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedPatientIds,
} from '../services/authorizationService.js';
import {
  emitCareSyncForFamily,
  logActivity,
  notifyFamilyCareTeam,
} from '../services/activityService.js';
import {
  ensureUpcomingSchedulesForPatients,
  parseTimes,
  reconcileMedicationSchedule,
  recordMedicationAudit,
} from '../services/scheduleService.js';
import {
  deductInventoryForRecord,
  reconcileInventoryForCorrection,
} from '../services/inventoryService.js';
import { resolveReminderStateForSchedule } from '../services/reminderService.js';
import { getEffectiveRecordOutcome } from '../services/adherenceService.js';
import {
  evaluateScheduleState,
  getRelativeDateString,
  getTodayDateString,
  isValidDateString,
  normalizeAndValidateScheduledTimes,
  resolveValidTimeZone,
} from '../utils/dates.js';
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
  asyncHandler,
} from '../utils/errors.js';

const router = express.Router();

function formatMedication(med) {
  return {
    ...med,
    scheduledTimes: parseTimes(med.scheduledTimes),
  };
}

function enrichScheduleItem(schedule, now = new Date()) {
  const evalState = evaluateScheduleState(schedule, now, env.earlyRecordingWindowMinutes);
  return {
    ...schedule,
    scheduledAtUtc: evalState.scheduledAtUtc.toISOString(),
    availableFrom: evalState.availableFrom.toISOString(),
    displayStatus: evalState.displayStatus,
    canRecord: evalState.canRecord,
    isOverdue: evalState.isOverdue,
    isUpcoming: evalState.isUpcoming,
    msUntilAvailable: evalState.msUntilAvailable,
    reasonUnavailable: evalState.reasonUnavailable,
    latestRecord: schedule.record
      ? {
          ...schedule.record,
          effectiveStatus: getEffectiveRecordOutcome(schedule.record),
        }
      : null,
  };
}

const recordSummaryInclude = {
  family: { select: { id: true, familyName: true, careTimezone: true } },
  patient: { select: { id: true, fullName: true } },
  medication: { select: { id: true, name: true, dosage: true, form: true, timingInstruction: true } },
  nurse: { select: { id: true, name: true, email: true } },
  schedule: {
    select: {
      id: true,
      scheduledDate: true,
      scheduledTime: true,
      scheduledAtUtc: true,
      careTimezone: true,
      label: true,
      status: true,
    },
  },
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
};

function serializeRecord(rec) {
  return {
    ...rec,
    effectiveStatus: getEffectiveRecordOutcome(rec),
  };
}

// GET /api/medications — List medications & rolling schedules with authoritative eligibility state
router.get(
  '/medications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, activeOnly, includeCancelled } = req.query;
    const requestedHorizon = Math.min(
      60,
      Math.max(1, Number(req.query.daysAhead || env.defaultScheduleHorizonDays || 14))
    );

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
      return res.json({
        success: true,
        data: {
          medications: [],
          schedules: [],
          serverTimeUtc: new Date().toISOString(),
          careTimezone: env.careTimezone,
          earlyRecordingWindowMinutes: env.earlyRecordingWindowMinutes,
        },
      });
    }

    await ensureUpcomingSchedulesForPatients(patientIds, requestedHorizon);

    const now = new Date();
    const medications = await prisma.medication.findMany({
      where: {
        patientId: { in: patientIds },
        ...(activeOnly === 'true' ? { isActive: true } : {}),
      },
      include: {
        patient: { select: { id: true, fullName: true } },
        family: { select: { id: true, familyName: true, careTimezone: true } },
        linkedInventory: {
          select: { id: true, medicineName: true, currentStock: true, unit: true, lowStockThreshold: true },
        },
        audits: {
          include: { actor: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const schedules = await prisma.medicationSchedule.findMany({
      where: {
        patientId: { in: patientIds },
        ...(includeCancelled === 'true' ? {} : { isActive: true }),
        scheduledDate: {
          gte: getRelativeDateString(-2, now),
          lte: getRelativeDateString(requestedHorizon, now),
        },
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
            version: true,
          },
        },
        patient: { select: { id: true, fullName: true } },
        family: { select: { id: true, familyName: true, careTimezone: true } },
        record: {
          include: {
            audits: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
      orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
    });

    res.json({
      success: true,
      data: {
        serverTimeUtc: now.toISOString(),
        careTimezone: env.careTimezone,
        earlyRecordingWindowMinutes: env.earlyRecordingWindowMinutes,
        medications: medications.map(formatMedication),
        schedules: schedules.map((s) => enrichScheduleItem(s, now)),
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
    await ensureUpcomingSchedulesForPatients([req.params.id]);
    const now = new Date();

    const medications = await prisma.medication.findMany({
      where: { patientId: req.params.id },
      include: {
        linkedInventory: {
          select: { id: true, medicineName: true, currentStock: true, unit: true },
        },
        audits: {
          include: { actor: { select: { id: true, name: true, role: true } } },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        schedules: {
          where: { isActive: true },
          include: {
            record: {
              include: { audits: { orderBy: { createdAt: 'asc' } } },
            },
          },
          orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      success: true,
      data: {
        serverTimeUtc: now.toISOString(),
        medications: medications.map((m) => ({
          ...formatMedication(m),
          schedules: m.schedules.map((s) => enrichScheduleItem({ ...s, medication: m }, now)),
        })),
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
  scheduledTimes: z.array(z.string()).min(1, 'At least one scheduled time is required'),
  timingInstruction: z.string().trim().max(80).optional().or(z.literal('')),
  prescribedBy: z.string().trim().max(120).optional().or(z.literal('')),
  prescriptionRef: z.string().trim().max(120).optional().or(z.literal('')),
  startDate: z.string().trim().max(30).optional().or(z.literal('')),
  endDate: z.string().trim().max(30).optional().nullable().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  scheduleHorizonDays: z.number().int().min(1).max(90).optional(),
  inventoryItemId: z.string().optional().nullable().or(z.literal('')),
  inventoryQuantityPerDose: z.number().int().min(1).max(20).optional(),
});

// POST /api/patients/:id/medications — ONLY Family Member
router.post(
  '/patients/:id/medications',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const patient = await assertCanAccessPatient(req.user, req.params.id);
    const parsed = createMedicationSchema.parse(req.body);

    const timesCheck = normalizeAndValidateScheduledTimes(parsed.scheduledTimes);
    if (!timesCheck.valid) {
      throw new ValidationError(timesCheck.error);
    }

    const familyId =
      parsed.familyId || req.user.familyProfile?.id || patient.familyLinks[0]?.familyId;
    if (!familyId) {
      throw new ValidationError('Family ID is required to create medication.');
    }
    const family = await assertCanAccessFamily(req.user, familyId);
    const tz = resolveValidTimeZone(family.careTimezone);

    const startDate = parsed.startDate ? parsed.startDate : getTodayDateString(new Date(), tz);
    if (!isValidDateString(startDate)) {
      throw new ValidationError('Start date must use YYYY-MM-DD format.');
    }
    const endDate = parsed.endDate ? parsed.endDate : null;
    if (endDate && !isValidDateString(endDate)) {
      throw new ValidationError('End date must use YYYY-MM-DD format.');
    }
    if (endDate && endDate < startDate) {
      throw new ValidationError('End date cannot be earlier than start date.');
    }

    const inventoryItemId = parsed.inventoryItemId || null;
    if (inventoryItemId) {
      const inv = await prisma.medicineInventory.findUnique({ where: { id: inventoryItemId } });
      if (!inv || inv.familyId !== familyId) {
        throw new ValidationError('Selected inventory item does not belong to this family.');
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const medication = await tx.medication.create({
        data: {
          patientId: patient.id,
          familyId,
          name: parsed.name,
          dosage: parsed.dosage,
          form: parsed.form || 'Tablet',
          frequency: parsed.frequency,
          scheduledTimes: JSON.stringify(timesCheck.times),
          timingInstruction: parsed.timingInstruction || 'After Food',
          prescribedBy: parsed.prescribedBy || patient.primaryDoctorName || null,
          prescriptionRef: parsed.prescriptionRef || null,
          startDate,
          endDate,
          notes: parsed.notes || null,
          version: 1,
          scheduleHorizonDays: parsed.scheduleHorizonDays || env.defaultScheduleHorizonDays || 14,
          inventoryItemId,
          inventoryQuantityPerDose: parsed.inventoryQuantityPerDose || 1,
          createdByUserId: req.user.id,
        },
      });

      await recordMedicationAudit(tx, {
        medicationId: medication.id,
        actorUserId: req.user.id,
        version: 1,
        actionType: 'CREATED',
        previousMed: null,
        newMed: medication,
        reason: 'Initial prescribed medication entered.',
      });

      await reconcileMedicationSchedule(tx, medication, {
        careTimezone: tz,
      });

      const schedulesCreated = await tx.medicationSchedule.findMany({
        where: { medicationId: medication.id, isActive: true },
        orderBy: [{ scheduledDate: 'asc' }, { scheduledTime: 'asc' }],
      });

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
          domain: 'medications',
          action: 'created',
        },
        tx
      );

      return { medication, schedules: schedulesCreated };
    });

    res.status(201).json({
      success: true,
      data: {
        medication: formatMedication(result.medication),
        schedules: result.schedules.map((s) => enrichScheduleItem({ ...s, medication: result.medication })),
      },
    });
  })
);

// PATCH /api/medications/:id — Edit, Discontinue, or Reactivate with full schedule reconciliation + versioning
router.patch(
  '/medications/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.medication.findUnique({
      where: { id: req.params.id },
      include: { patient: true, family: { select: { careTimezone: true } } },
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
      scheduledTimes: z.array(z.string()).min(1).optional(),
      timingInstruction: z.string().trim().max(80).optional().nullable(),
      prescribedBy: z.string().trim().max(120).optional().nullable(),
      prescriptionRef: z.string().trim().max(120).optional().nullable(),
      startDate: z.string().trim().max(30).optional(),
      endDate: z.string().trim().max(30).optional().nullable().or(z.literal('')),
      notes: z.string().trim().max(500).optional().nullable(),
      isActive: z.boolean().optional(),
      scheduleHorizonDays: z.number().int().min(1).max(90).optional(),
      inventoryItemId: z.string().optional().nullable().or(z.literal('')),
      inventoryQuantityPerDose: z.number().int().min(1).max(20).optional(),
      auditReason: z.string().trim().max(300).optional(),
    });
    const parsed = schema.parse(req.body);

    let validatedTimesJson;
    if (parsed.scheduledTimes) {
      const timesCheck = normalizeAndValidateScheduledTimes(parsed.scheduledTimes);
      if (!timesCheck.valid) {
        throw new ValidationError(timesCheck.error);
      }
      validatedTimesJson = JSON.stringify(timesCheck.times);
    }

    const nextStartDate = parsed.startDate !== undefined ? parsed.startDate : existing.startDate;
    const nextEndDate =
      parsed.endDate !== undefined ? (parsed.endDate || null) : existing.endDate;

    if (nextStartDate && !isValidDateString(nextStartDate)) {
      throw new ValidationError('Start date must use YYYY-MM-DD format.');
    }
    if (nextEndDate && !isValidDateString(nextEndDate)) {
      throw new ValidationError('End date must use YYYY-MM-DD format.');
    }
    if (nextStartDate && nextEndDate && nextEndDate < nextStartDate) {
      throw new ValidationError('End date cannot be earlier than start date.');
    }

    let nextInventoryItemId =
      parsed.inventoryItemId !== undefined ? (parsed.inventoryItemId || null) : existing.inventoryItemId;
    if (nextInventoryItemId) {
      const inv = await prisma.medicineInventory.findUnique({ where: { id: nextInventoryItemId } });
      if (!inv || inv.familyId !== existing.familyId) {
        throw new ValidationError('Selected inventory item does not belong to this family.');
      }
    }

    const now = new Date();
    const isDiscontinuing = parsed.isActive === false && existing.isActive === true;
    const isReactivating = parsed.isActive === true && existing.isActive === false;

    const actionType = isDiscontinuing
      ? 'DISCONTINUED'
      : isReactivating
      ? 'REACTIVATED'
      : 'UPDATED';

    const result = await prisma.$transaction(async (tx) => {
      const nextVersion = (existing.version || 1) + 1;
      const updatePayload = {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.dosage !== undefined ? { dosage: parsed.dosage } : {}),
        ...(parsed.form !== undefined ? { form: parsed.form } : {}),
        ...(parsed.frequency !== undefined ? { frequency: parsed.frequency } : {}),
        ...(validatedTimesJson !== undefined ? { scheduledTimes: validatedTimesJson } : {}),
        ...(parsed.timingInstruction !== undefined ? { timingInstruction: parsed.timingInstruction } : {}),
        ...(parsed.prescribedBy !== undefined ? { prescribedBy: parsed.prescribedBy } : {}),
        ...(parsed.prescriptionRef !== undefined ? { prescriptionRef: parsed.prescriptionRef } : {}),
        ...(parsed.startDate !== undefined ? { startDate: nextStartDate } : {}),
        ...(parsed.endDate !== undefined ? { endDate: nextEndDate } : {}),
        ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
        ...(parsed.scheduleHorizonDays !== undefined
          ? { scheduleHorizonDays: parsed.scheduleHorizonDays }
          : {}),
        ...(parsed.inventoryItemId !== undefined ? { inventoryItemId: nextInventoryItemId } : {}),
        ...(parsed.inventoryQuantityPerDose !== undefined
          ? { inventoryQuantityPerDose: parsed.inventoryQuantityPerDose }
          : {}),
        ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
        ...(isDiscontinuing ? { discontinuedAt: now } : {}),
        ...(isReactivating ? { discontinuedAt: null } : {}),
        version: nextVersion,
      };

      const med = await tx.medication.update({
        where: { id: existing.id },
        data: updatePayload,
      });

      const reconciliation = await reconcileMedicationSchedule(tx, med, {
        careTimezone: existing.family?.careTimezone,
        now,
        cancelReason: isDiscontinuing
          ? parsed.auditReason || 'Medication discontinued by caregiver'
          : parsed.auditReason || 'Prescription timing or schedule updated',
      });

      await recordMedicationAudit(tx, {
        medicationId: med.id,
        actorUserId: req.user.id,
        version: nextVersion,
        actionType,
        previousMed: existing,
        newMed: med,
        reason:
          parsed.auditReason ||
          (isDiscontinuing
            ? 'Medication discontinued; future pending doses cancelled.'
            : isReactivating
            ? 'Medication reactivated; upcoming doses generated.'
            : 'Prescription details or timings updated; pending schedules reconciled.'),
      });

      const verb = isDiscontinuing
        ? 'Discontinued'
        : isReactivating
        ? 'Reactivated'
        : 'Updated';

      await logActivity(
        {
          userId: req.user.id,
          familyId: existing.familyId,
          patientId: existing.patientId,
          actionType: `MEDICATION_${actionType}`,
          entityType: 'Medication',
          entityId: med.id,
          summary: `${verb} ${med.name} (${med.dosage}) for ${existing.patient.fullName} (v${nextVersion}; ${reconciliation.cancelledCount} cancelled, ${reconciliation.createdCount + reconciliation.reactivatedCount} scheduled).`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId: existing.familyId,
          patientId: existing.patientId,
          excludeUserId: req.user.id,
          type: 'MEDICATION_DUE',
          title: `Prescription ${verb}: ${med.name}`,
          message: `${req.user.name} ${verb.toLowerCase()} ${med.name} (${med.dosage}) for ${existing.patient.fullName}.`,
          relatedEntityType: 'Medication',
          relatedEntityId: med.id,
          domain: 'medications',
          action: actionType.toLowerCase(),
        },
        tx
      );

      return { med, reconciliation };
    });

    res.json({
      success: true,
      data: {
        medication: formatMedication(result.med),
        reconciliation: result.reconciliation,
      },
    });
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
      ...(dateFrom || dateTo
        ? {
            recordedAt: {
              ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
              ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const records = await prisma.medicationRecord.findMany({
      where,
      include: recordSummaryInclude,
      orderBy: { recordedAt: 'desc' },
    });

    const serialized = records.map(serializeRecord).filter((r) => {
      if (!administrationStatus) return true;
      return r.administrationStatus === administrationStatus || r.effectiveStatus === administrationStatus;
    });

    res.json({ success: true, data: { records: serialized } });
  })
);

const recordMedicationSchema = z.object({
  scheduleId: z.string().trim().optional().or(z.literal('')),
  clientRequestId: z.string().trim().max(120).optional().or(z.literal('')),
  medicationId: z.string().min(1, 'Medication is required'),
  patientId: z.string().min(1, 'Patient is required'),
  familyId: z.string().optional().or(z.literal('')),
  administrationStatus: z.enum(['GIVEN', 'NOT_GIVEN'], {
    errorMap: () => ({ message: 'Please explicitly select Given or Not Given.' }),
  }),
  reasonIfNotGiven: z.string().trim().max(400).optional().or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  cameraExceptionReason: z.string().trim().max(300).optional().or(z.literal('')),
  isManualException: z.union([z.boolean(), z.literal('true'), z.literal('false')]).optional(),
  manualExceptionReason: z.string().trim().max(400).optional().or(z.literal('')),
});

// POST /api/medication-records — Nurse records Given or Not Given with strict eligibility & idempotency
router.post(
  '/medication-records',
  requireAuth,
  requireRole('NURSE'),
  uploadPhoto.single('photo'),
  asyncHandler(async (req, res) => {
    try {
      const parsed = recordMedicationSchema.parse(req.body);
      const clientRequestId = parsed.clientRequestId || null;

      // 1. Idempotent replay check before doing any writes
      if (clientRequestId) {
        const existingByKey = await prisma.medicationRecord.findUnique({
          where: { clientRequestId },
          include: recordSummaryInclude,
        });
        if (existingByKey) {
          await assertCanAccessPatient(req.user, existingByKey.patientId);
          return res.status(200).json({
            success: true,
            idempotentReplay: true,
            data: { record: serializeRecord(existingByKey) },
          });
        }
      }

      if (
        parsed.administrationStatus === 'NOT_GIVEN' &&
        (!parsed.reasonIfNotGiven || parsed.reasonIfNotGiven.trim().length < 3)
      ) {
        throw new ValidationError('A meaningful reason (at least 3 characters) is required when marking a dose Not Given.');
      }

      if (req.file && req.file.size === 0) {
        throw new ValidationError('Captured photograph file is empty.');
      }

      const patient = await assertCanAccessPatient(req.user, parsed.patientId);
      const medication = await prisma.medication.findUnique({
        where: { id: parsed.medicationId },
        include: { family: { select: { careTimezone: true } } },
      });
      if (!medication || medication.patientId !== patient.id) {
        throw new NotFoundError('Medication does not match the selected patient.');
      }

      await assertCanAccessFamily(req.user, medication.familyId);

      if (!medication.isActive) {
        throw new ConflictError(
          'This medication has been discontinued and cannot be recorded.'
        );
      }

      const manualException = parsed.isManualException === true || parsed.isManualException === 'true';
      if (!parsed.scheduleId && !manualException) {
        throw new ValidationError(
          'Please select an eligible scheduled dose slot. Unscheduled manual recording is disabled for standard workflow.'
        );
      }
      if (!parsed.scheduleId && manualException && (!parsed.manualExceptionReason || parsed.manualExceptionReason.trim().length < 10)) {
        throw new ValidationError(
          'An audited manual exception requires at least 10 characters explaining the authorization.'
        );
      }

      const now = new Date();
      let schedule = null;
      if (parsed.scheduleId) {
        schedule = await prisma.medicationSchedule.findUnique({
          where: { id: parsed.scheduleId },
          include: { record: true, medication: { select: { isActive: true } } },
        });
        if (!schedule || schedule.medicationId !== medication.id) {
          throw new NotFoundError('Medication schedule slot not found.');
        }
        if (schedule.status === 'CANCELLED' || !schedule.isActive) {
          throw new ConflictError(
            'This scheduled dose was cancelled or superseded by a prescription edit.'
          );
        }
        if (schedule.record || schedule.status === 'GIVEN' || schedule.status === 'NOT_GIVEN') {
          throw new ConflictError(
            'This scheduled dose has already been recorded. Submit an audit correction if an amendment is needed.'
          );
        }

        const evalState = evaluateScheduleState(
          schedule,
          now,
          env.earlyRecordingWindowMinutes
        );
        if (evalState.isUpcoming) {
          throw new AppError(
            evalState.reasonUnavailable,
            400,
            'DOSE_NOT_YET_ELIGIBLE'
          );
        }
      }

      const tz = resolveValidTimeZone(
        schedule?.careTimezone || medication.family?.careTimezone || env.careTimezone
      );
      const scheduledAt = schedule
        ? evaluateScheduleState(schedule, now, env.earlyRecordingWindowMinutes).scheduledAtUtc
        : now;

      const cameraExceptionReason = !req.file && parsed.cameraExceptionReason
        ? parsed.cameraExceptionReason.trim()
        : null;
      const proofStatus = req.file ? 'PHOTO_CAPTURED' : 'REPORTED_NO_PHOTO';

      let createdRecord;
      try {
        createdRecord = await prisma.$transaction(async (tx) => {
          // Atomic status guard prevents concurrent nurses racing on the same PENDING/MISSED schedule
          if (schedule) {
            const locked = await tx.medicationSchedule.updateMany({
              where: {
                id: schedule.id,
                isActive: true,
                status: { in: ['PENDING', 'MISSED'] },
              },
              data: { status: parsed.administrationStatus },
            });
            if (locked.count === 0) {
              throw new ConflictError(
                'This scheduled dose was just updated or recorded by another caregiver.'
              );
            }
          }

          const record = await tx.medicationRecord.create({
            data: {
              scheduleId: schedule ? schedule.id : null,
              clientRequestId,
              medicationId: medication.id,
              patientId: patient.id,
              familyId: medication.familyId,
              nurseUserId: req.user.id,
              scheduledAt,
              careTimezone: tz,
              administrationStatus: parsed.administrationStatus,
              reasonIfNotGiven:
                parsed.administrationStatus === 'NOT_GIVEN' ? parsed.reasonIfNotGiven.trim() : null,
              notes: parsed.notes || null,
              effectiveStatus: parsed.administrationStatus,
              effectiveReason:
                parsed.administrationStatus === 'NOT_GIVEN' ? parsed.reasonIfNotGiven.trim() : null,
              effectiveNotes: parsed.notes || null,
              cameraExceptionReason,
              proofStatus,
            },
          });

          if (schedule) {
            await resolveReminderStateForSchedule(
              tx,
              schedule.id,
              `RECORDED_${parsed.administrationStatus}`,
              now
            );
          }

          if (req.file) {
            const fileBytes = fs.existsSync(req.file.path)
              ? fs.readFileSync(req.file.path)
              : null;
            await tx.recordAttachment.create({
              data: {
                medicationRecordId: record.id,
                fileName: req.file.filename,
                originalName: req.file.originalname,
                mimeType: req.file.mimetype,
                fileSize: req.file.size,
                storagePath: req.file.path,
                fileData: fileBytes,
                uploadedByUserId: req.user.id,
              },
            });
          }

          // Explicit linked inventory deduction on GIVEN only
          if (parsed.administrationStatus === 'GIVEN') {
            await deductInventoryForRecord(tx, {
              medication,
              record,
              actorUserId: req.user.id,
              patientId: patient.id,
            });
          }

          const auditReasonParts = ['Initial medication administration record submitted.'];
          if (manualException && parsed.manualExceptionReason) {
            auditReasonParts.push(`Manual Exception Justification: ${parsed.manualExceptionReason.trim()}`);
          }
          if (cameraExceptionReason) {
            auditReasonParts.push(`Camera Exception: ${cameraExceptionReason}`);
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
              reason: auditReasonParts.join(' | '),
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
              type:
                parsed.administrationStatus === 'NOT_GIVEN'
                  ? 'MEDICATION_EXCEPTION'
                  : 'MEDICATION_RECORDED',
              title:
                parsed.administrationStatus === 'GIVEN'
                  ? 'Medication Dose Recorded'
                  : 'Medication Not Given — Exception Logged',
              message:
                parsed.administrationStatus === 'GIVEN'
                  ? `${req.user.name} recorded ${medication.name} (${medication.dosage}) as Given for ${patient.fullName}.`
                  : `${req.user.name} marked ${medication.name} (${medication.dosage}) Not Given for ${patient.fullName}. Reason: ${parsed.reasonIfNotGiven.trim()}`,
              relatedEntityType: 'MedicationRecord',
              relatedEntityId: record.id,
              domain: 'medications',
              action: 'recorded',
            },
            tx
          );

          return tx.medicationRecord.findUnique({
            where: { id: record.id },
            include: recordSummaryInclude,
          });
        });
      } catch (txErr) {
        if (txErr?.code === 'P2002') {
          if (clientRequestId) {
            const replay = await prisma.medicationRecord.findUnique({
              where: { clientRequestId },
              include: recordSummaryInclude,
            });
            if (replay) {
              if (req.file?.path) deleteUploadedFileSafe(req.file.path);
              return res.status(200).json({
                success: true,
                idempotentReplay: true,
                data: { record: serializeRecord(replay) },
              });
            }
          }
          throw new ConflictError(
            'This scheduled dose has already been recorded concurrently by another request.'
          );
        }
        throw txErr;
      }

      // Ensure actor's dashboard & schedule views sync via SSE
      await emitCareSyncForFamily({
        familyId: medication.familyId,
        patientId: patient.id,
        actorUserId: req.user.id,
        domain: 'medications',
        action: 'recorded',
        entityId: createdRecord.id,
      });

      res.status(201).json({ success: true, data: { record: serializeRecord(createdRecord) } });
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
      include: recordSummaryInclude,
    });
    if (!record) {
      throw new NotFoundError('Medication record not found.');
    }

    await assertCanAccessPatient(req.user, record.patientId);
    res.json({ success: true, data: { record: serializeRecord(record) } });
  })
);

// POST /api/medication-records/:id/corrections — Immutable audit correction updating authoritative effective status & reconciling schedule/inventory/reminders
router.post(
  '/medication-records/:id/corrections',
  requireAuth,
  requireRole('NURSE', 'FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const record = await prisma.medicationRecord.findUnique({
      where: { id: req.params.id },
      include: {
        medication: true,
        patient: true,
        audits: { orderBy: { createdAt: 'asc' } },
      },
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

    const previousEffective = getEffectiveRecordOutcome(record);
    const nextEffective =
      parsed.actionType === 'CORRECTION' && parsed.correctedStatus
        ? parsed.correctedStatus
        : previousEffective;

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

      // Preserve original administrationStatus, reasonIfNotGiven, notes, recordedAt, nurseUserId untouched!
      await tx.medicationRecord.update({
        where: { id: record.id },
        data: {
          effectiveStatus: nextEffective,
          ...(parsed.correctedReason !== undefined
            ? { effectiveReason: parsed.correctedReason }
            : {}),
          ...(parsed.correctedNotes !== undefined
            ? { effectiveNotes: parsed.correctedNotes }
            : {}),
          proofStatus: nextProofStatus,
        },
      });

      if (record.scheduleId && nextEffective) {
        await tx.medicationSchedule.update({
          where: { id: record.scheduleId },
          data: { status: nextEffective },
        });
        await resolveReminderStateForSchedule(
          tx,
          record.scheduleId,
          `AUDIT_${nextEffective}`
        );
      }

      if (parsed.actionType === 'CORRECTION' && previousEffective !== nextEffective) {
        await reconcileInventoryForCorrection(tx, {
          medication: record.medication,
          record,
          previousEffectiveStatus: previousEffective,
          nextEffectiveStatus: nextEffective,
          actorUserId: req.user.id,
        });
      }

      await logActivity(
        {
          userId: req.user.id,
          familyId: record.familyId,
          patientId: record.patientId,
          actionType: 'MEDICATION_RECORD_AUDIT',
          entityType: 'MedicationRecord',
          entityId: record.id,
          summary: `${req.user.name} logged an audit ${parsed.actionType.toLowerCase()} on ${record.medication.name} for ${record.patient.fullName} (effective: ${nextEffective}).`,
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
          domain: 'medications',
          action: 'corrected',
        },
        tx
      );

      return audit;
    });

    res.status(201).json({
      success: true,
      data: {
        audit: updated,
        effectiveStatus: nextEffective,
      },
    });
  })
);

// GET /api/attachments/:id — Protected image retrieval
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
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (fs.existsSync(filePath)) {
      return res.sendFile(filePath);
    }

    if (attachment.fileData) {
      return res.send(Buffer.from(attachment.fileData));
    }

    throw new NotFoundError('Attachment file missing on server storage.');
  })
);

export default router;
