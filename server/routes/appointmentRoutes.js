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
import {
  isValidDateString,
  isValidTimeString,
  resolveValidTimeZone,
  zonedDateTimeToUtc,
} from '../utils/dates.js';
import { ConflictError, NotFoundError, ValidationError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// GET /api/appointments
router.get(
  '/appointments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { familyId, patientId, status } = req.query;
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
      return res.json({ success: true, data: { appointments: [] } });
    }

    const appointments = await prisma.appointment.findMany({
      where: {
        patientId: { in: patientIds },
        ...(status ? { status: String(status) } : {}),
      },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        createdBy: { select: { id: true, name: true, role: true } },
      },
      orderBy: [{ appointmentDate: 'asc' }, { appointmentTime: 'asc' }],
    });

    res.json({ success: true, data: { appointments } });
  })
);

const createAppointmentSchema = z.object({
  familyId: z.string().optional(),
  patientId: z.string().min(1, 'Patient is required'),
  doctorName: z.string().trim().min(2, 'Doctor or provider name is required').max(120),
  specialty: z.string().trim().max(100).optional().or(z.literal('')),
  clinicOrLocation: z.string().trim().max(180).optional().or(z.literal('')),
  appointmentDate: z
    .string()
    .refine((v) => isValidDateString(v), 'Valid calendar date YYYY-MM-DD required'),
  appointmentTime: z
    .string()
    .trim()
    .refine((v) => isValidTimeString(v), 'Appointment time must use 24-hour HH:mm format'),
  appointmentType: z
    .enum(['IN_PERSON', 'TELECONSULTATION', 'FOLLOW_UP', 'DIAGNOSTIC'])
    .default('IN_PERSON'),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

// POST /api/appointments
router.post(
  '/appointments',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const parsed = createAppointmentSchema.parse(req.body);
    const patient = await assertCanAccessPatient(req.user, parsed.patientId);
    const familyId = parsed.familyId || patient.familyLinks[0]?.familyId;
    if (!familyId) {
      throw new ValidationError('Family ID is required for appointment.');
    }
    await assertCanAccessFamily(req.user, familyId);

    const appointment = await prisma.$transaction(async (tx) => {
      const created = await tx.appointment.create({
        data: {
          familyId,
          patientId: patient.id,
          createdByUserId: req.user.id,
          doctorName: parsed.doctorName,
          specialty: parsed.specialty || null,
          clinicOrLocation: parsed.clinicOrLocation || null,
          appointmentDate: parsed.appointmentDate,
          appointmentTime: parsed.appointmentTime,
          appointmentType: parsed.appointmentType,
          status: 'SCHEDULED',
          notes: parsed.notes || null,
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId: patient.id,
          actionType: 'APPOINTMENT_CREATED',
          entityType: 'Appointment',
          entityId: created.id,
          summary: `${req.user.name} scheduled appointment with ${created.doctorName} for ${patient.fullName} on ${created.appointmentDate}.`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId,
          patientId: patient.id,
          excludeUserId: req.user.id,
          type: 'APPOINTMENT',
          title: 'New Medical Appointment Scheduled',
          message: `${patient.fullName} has an appointment with ${created.doctorName} on ${created.appointmentDate} at ${created.appointmentTime}.`,
          relatedEntityType: 'Appointment',
          relatedEntityId: created.id,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { appointment } });
  })
);

// GET /api/appointments/:id
router.get(
  '/appointments/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const appointment = await prisma.appointment.findUnique({
      where: { id: req.params.id },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
      },
    });
    if (!appointment) {
      throw new NotFoundError('Appointment not found.');
    }
    await assertCanAccessPatient(req.user, appointment.patientId);
    res.json({ success: true, data: { appointment } });
  })
);

// PATCH /api/appointments/:id
router.patch(
  '/appointments/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.appointment.findUnique({
      where: { id: req.params.id },
      include: { patient: true, family: { select: { careTimezone: true } } },
    });
    if (!existing) {
      throw new NotFoundError('Appointment not found.');
    }
    await assertCanAccessPatient(req.user, existing.patientId);

    const schema = z.object({
      status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED', 'RESCHEDULED']).optional(),
      appointmentDate: z
        .string()
        .refine((v) => isValidDateString(v), 'Valid calendar date YYYY-MM-DD required')
        .optional(),
      appointmentTime: z
        .string()
        .trim()
        .refine((v) => isValidTimeString(v), 'Time must use HH:mm format')
        .optional(),
      clinicOrLocation: z.string().trim().max(180).optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
      confirmFutureCompletion: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);

    // Enforce valid status transitions
    if (existing.status === 'COMPLETED' && parsed.status && parsed.status !== 'COMPLETED') {
      throw new ConflictError('A completed appointment cannot be transitioned back to active/cancelled.');
    }
    if (existing.status === 'CANCELLED' && parsed.status && parsed.status !== 'CANCELLED') {
      throw new ConflictError('Cancelled appointments cannot be reopened. Please create a new appointment.');
    }

    const nextDate = parsed.appointmentDate || existing.appointmentDate;
    const nextTime = parsed.appointmentTime || existing.appointmentTime;
    const tz = resolveValidTimeZone(existing.family?.careTimezone);
    const apptUtc = isValidTimeString(nextTime)
      ? zonedDateTimeToUtc(nextDate, nextTime, tz)
      : zonedDateTimeToUtc(nextDate, '09:00', tz);

    if (
      parsed.status === 'COMPLETED' &&
      apptUtc.getTime() > Date.now() &&
      !parsed.confirmFutureCompletion
    ) {
      throw new ValidationError(
        'This appointment is still scheduled in the future. Confirm early completion before marking it completed.',
        { code: 'FUTURE_APPOINTMENT_CONFIRM_REQUIRED', requiresConfirmation: true }
      );
    }

    const { confirmFutureCompletion: _ignoreConfirm, ...updateFields } = parsed;

    const updated = await prisma.$transaction(async (tx) => {
      const appt = await tx.appointment.update({
        where: { id: existing.id },
        data: updateFields,
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
        },
      });

      await logActivity(
        {
          userId: req.user.id,
          familyId: existing.familyId,
          patientId: existing.patientId,
          actionType: 'APPOINTMENT_UPDATED',
          entityType: 'Appointment',
          entityId: appt.id,
          summary: `${req.user.name} updated appointment with ${appt.doctorName} (${appt.status}).`,
        },
        tx
      );

      await notifyFamilyCareTeam(
        {
          familyId: existing.familyId,
          patientId: existing.patientId,
          excludeUserId: req.user.id,
          type: 'APPOINTMENT',
          title: 'Appointment Updated',
          message: `Appointment with ${appt.doctorName} for ${existing.patient.fullName} is now ${appt.status}.`,
          relatedEntityType: 'Appointment',
          relatedEntityId: appt.id,
          domain: 'appointments',
          action: 'updated',
        },
        tx
      );

      return appt;
    });

    res.json({ success: true, data: { appointment: updated } });
  })
);

export default router;
