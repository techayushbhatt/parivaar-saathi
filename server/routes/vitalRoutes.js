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
import { ValidationError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// GET /api/vitals
router.get(
  '/vitals',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { patientId } = req.query;
    let patientIds = await getAuthorizedPatientIds(req.user);

    if (patientId) {
      await assertCanAccessPatient(req.user, String(patientId));
      patientIds = [String(patientId)];
    }

    if (patientIds.length === 0) {
      return res.json({ success: true, data: { vitals: [] } });
    }

    const vitals = await prisma.patientVital.findMany({
      where: { patientId: { in: patientIds } },
      include: {
        patient: { select: { id: true, fullName: true } },
        recordedBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: { recordedAt: 'desc' },
      take: 100,
    });

    res.json({ success: true, data: { vitals } });
  })
);

const createVitalSchema = z.object({
  patientId: z.string().min(1, 'Patient is required'),
  familyId: z.string().optional(),
  systolicBp: z.number().int().min(40).max(260).optional().nullable(),
  diastolicBp: z.number().int().min(20).max(160).optional().nullable(),
  bloodSugar: z.number().int().min(20).max(800).optional().nullable(),
  pulseRate: z.number().int().min(25).max(240).optional().nullable(),
  temperatureF: z.number().min(90).max(110).optional().nullable(),
  spo2: z.number().int().min(50).max(100).optional().nullable(),
  notes: z.string().trim().max(400).optional().or(z.literal('')),
});

// POST /api/vitals
router.post(
  '/vitals',
  requireAuth,
  requireRole('NURSE', 'FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const parsed = createVitalSchema.parse(req.body);
    if (
      parsed.systolicBp == null &&
      parsed.diastolicBp == null &&
      parsed.bloodSugar == null &&
      parsed.pulseRate == null &&
      parsed.temperatureF == null &&
      parsed.spo2 == null
    ) {
      throw new ValidationError('Provide at least one vital measurement.');
    }

    const patient = await assertCanAccessPatient(req.user, parsed.patientId);
    const familyId = parsed.familyId || patient.familyLinks[0]?.familyId;
    if (!familyId) {
      throw new ValidationError('Family ID is required for recording vitals.');
    }
    await assertCanAccessFamily(req.user, familyId);

    const vital = await prisma.$transaction(async (tx) => {
      const created = await tx.patientVital.create({
        data: {
          patientId: patient.id,
          familyId,
          recordedByUserId: req.user.id,
          systolicBp: parsed.systolicBp ?? null,
          diastolicBp: parsed.diastolicBp ?? null,
          bloodSugar: parsed.bloodSugar ?? null,
          pulseRate: parsed.pulseRate ?? null,
          temperatureF: parsed.temperatureF ?? null,
          spo2: parsed.spo2 ?? null,
          notes: parsed.notes || null,
        },
        include: {
          patient: { select: { id: true, fullName: true } },
          recordedBy: { select: { id: true, name: true, role: true } },
        },
      });

      const summaryParts = [];
      if (created.systolicBp && created.diastolicBp) {
        summaryParts.push(`BP ${created.systolicBp}/${created.diastolicBp}`);
      }
      if (created.bloodSugar) summaryParts.push(`Sugar ${created.bloodSugar} mg/dL`);
      if (created.pulseRate) summaryParts.push(`Pulse ${created.pulseRate} bpm`);
      if (created.spo2) summaryParts.push(`SpO2 ${created.spo2}%`);
      if (created.temperatureF) summaryParts.push(`Temp ${created.temperatureF}°F`);

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId: patient.id,
          actionType: 'VITALS_RECORDED',
          entityType: 'PatientVital',
          entityId: created.id,
          summary: `${req.user.name} logged vitals for ${patient.fullName}: ${summaryParts.join(', ')}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId,
          patientId: patient.id,
          excludeUserId: req.user.id,
          type: 'CARE_TASK',
          title: 'Patient Vitals Updated',
          message: `${req.user.name} recorded vitals for ${patient.fullName} (${summaryParts.join(', ')}).`,
          relatedEntityType: 'PatientVital',
          relatedEntityId: created.id,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { vital } });
  })
);

export default router;

