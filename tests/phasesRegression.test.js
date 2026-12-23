import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import prisma from '../server/db/prisma.js';
import { createApp } from '../server/app.js';
import { seedDatabase } from '../prisma/seed.js';
import {
  evaluateScheduleState,
  getTodayDateString,
  normalizeAndValidateScheduledTimes,
  zonedDateTimeToUtc,
} from '../server/utils/dates.js';
import { ensureUpcomingSchedulesForPatients } from '../server/services/scheduleService.js';
import { processDueAndOverdueReminders } from '../server/services/reminderService.js';
import { computePatientAdherence } from '../server/services/adherenceService.js';
import { careEventBus } from '../server/services/eventBus.js';

const app = createApp();
let seeded;

async function loginAs(email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return { agent, user: res.body.data.user };
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  seeded = await seedDatabase();
});

afterAll(async () => {
  await seedDatabase();
  await prisma.$disconnect();
});

describe('Phase 1-6 Engineering Regression Suite', () => {
  describe('Phase 1: Scheduling, Editing, Discontinuation, Reactivation & Timezones', () => {
    it('converts Asia/Kolkata local wall time cleanly to UTC and preserves midnight & DST boundaries', () => {
      // 09:00 IST MUST be 03:30 UTC (never 09:00 UTC -> 14:30 IST!)
      const istMorning = zonedDateTimeToUtc('2026-12-23', '09:00', 'Asia/Kolkata');
      expect(istMorning.toISOString()).toBe('2026-12-23T03:30:00.000Z');

      // Midnight IST crossing previous UTC calendar date
      const istMidnightPast = zonedDateTimeToUtc('2026-12-23', '01:00', 'Asia/Kolkata');
      expect(istMidnightPast.toISOString()).toBe('2026-12-22T19:30:00.000Z');
      expect(getTodayDateString(istMidnightPast, 'Asia/Kolkata')).toBe('2026-12-23');

      // US Eastern DST spring-forward vs standard time
      const estJan = zonedDateTimeToUtc('2026-01-15', '09:00', 'America/New_York');
      const edtJul = zonedDateTimeToUtc('2026-07-15', '09:00', 'America/New_York');
      expect(estJan.toISOString()).toBe('2026-01-15T14:00:00.000Z');
      expect(edtJul.toISOString()).toBe('2026-07-15T13:00:00.000Z');
    });

    it('rejects duplicate or invalid scheduled times and enforces start/end dates & rolling horizon', async () => {
      expect(normalizeAndValidateScheduledTimes(['25:00']).valid).toBe(false);
      expect(normalizeAndValidateScheduledTimes(['08:00', '08:00']).valid).toBe(false);

      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const today = getTodayDateString(new Date(), 'Asia/Kolkata');

      const badTime = await priyaAgent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Invalid Time Med',
          dosage: '5 mg',
          frequency: 'Once Daily',
          scheduledTimes: ['24:30'],
        });
      expect(badTime.status).toBe(400);

      // 14-day rolling schedule generated when no early endDate limits it; ongoing works too
      const medRes = await priyaAgent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Vitamin D3',
          dosage: '1000 IU',
          frequency: 'Once Daily',
          scheduledTimes: ['09:30'],
          startDate: today,
          scheduleHorizonDays: 14,
        });
      expect(medRes.status).toBe(201);
      expect(medRes.body.data.schedules).toHaveLength(14);
      expect(medRes.body.data.medication.version).toBe(1);

      // Rolling call preserves idempotency (no duplicates across restarts)
      const beforeCount = await prisma.medicationSchedule.count({
        where: { medicationId: medRes.body.data.medication.id },
      });
      await ensureUpcomingSchedulesForPatients([seeded.patients.rameshPatient.id], 14);
      const afterCount = await prisma.medicationSchedule.count({
        where: { medicationId: medRes.body.data.medication.id },
      });
      expect(afterCount).toBe(beforeCount);

      // Editing timing cancels obsolete future PENDING slots, creates replacement slots, increments version
      const editRes = await priyaAgent
        .patch(`/api/medications/${medRes.body.data.medication.id}`)
        .send({
          scheduledTimes: ['11:00'],
          auditReason: 'Shifted after breakfast per physician.',
        });
      expect(editRes.status).toBe(200);
      expect(editRes.body.data.medication.version).toBe(2);
      expect(editRes.body.data.reconciliation.cancelledCount).toBeGreaterThanOrEqual(14);
      expect(editRes.body.data.reconciliation.createdCount).toBeGreaterThanOrEqual(14);

      const cancelledSlots = await prisma.medicationSchedule.count({
        where: {
          medicationId: medRes.body.data.medication.id,
          scheduledTime: '09:30',
          status: 'CANCELLED',
          isActive: false,
        },
      });
      expect(cancelledSlots).toBe(14);

      // Discontinuation cancels future active PENDING slots; reactivation restores them
      const discRes = await priyaAgent
        .patch(`/api/medications/${medRes.body.data.medication.id}`)
        .send({ isActive: false });
      expect(discRes.status).toBe(200);
      expect(
        await prisma.medicationSchedule.count({
          where: { medicationId: medRes.body.data.medication.id, isActive: true, status: 'PENDING' },
        })
      ).toBe(0);

      const reactRes = await priyaAgent
        .patch(`/api/medications/${medRes.body.data.medication.id}`)
        .send({ isActive: true });
      expect(reactRes.status).toBe(200);
      expect(
        await prisma.medicationSchedule.count({
          where: { medicationId: medRes.body.data.medication.id, isActive: true, status: 'PENDING' },
        })
      ).toBe(14);
    });
  });

  describe('Phase 2: Eligibility Window Boundaries, Concurrency, Idempotency & Exceptions', () => {
    it('enforces exact 10-minute early recording boundary and rejects concurrent/duplicate nurse submissions cleanly', async () => {
      const targetAt = zonedDateTimeToUtc('2026-12-24', '10:00', 'Asia/Kolkata');
      const schedSample = {
        scheduledDate: '2026-12-24',
        scheduledTime: '10:00',
        scheduledAtUtc: targetAt,
        careTimezone: 'Asia/Kolkata',
        status: 'PENDING',
        isActive: true,
      };

      // 09:49:59 IST -> locked UPCOMING
      const beforeBoundary = evaluateScheduleState(
        schedSample,
        new Date(targetAt.getTime() - 10 * 60 * 1000 - 1000),
        10
      );
      expect(beforeBoundary.displayStatus).toBe('UPCOMING');
      expect(beforeBoundary.canRecord).toBe(false);

      // Exactly 09:50:00 IST -> AVAILABLE
      const atBoundary = evaluateScheduleState(
        schedSample,
        new Date(targetAt.getTime() - 10 * 60 * 1000),
        10
      );
      expect(atBoundary.displayStatus).toBe('AVAILABLE');
      expect(atBoundary.canRecord).toBe(true);

      // 10:06:00 IST -> OVERDUE
      const afterOverdue = evaluateScheduleState(
        schedSample,
        new Date(targetAt.getTime() + 6 * 60 * 1000),
        10
      );
      expect(afterOverdue.displayStatus).toBe('OVERDUE');
      expect(afterOverdue.isOverdue).toBe(true);

      // Concurrency + Idempotency against DB
      const { agent: nurse1 } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const { agent: nurse2 } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');

      const med = await prisma.medication.findFirst({
        where: { patientId: seeded.patients.rameshPatient.id, isActive: true },
      });
      const liveSlot = await prisma.medicationSchedule.create({
        data: {
          medicationId: med.id,
          patientId: med.patientId,
          familyId: med.familyId,
          scheduledDate: getTodayDateString(new Date(), 'Asia/Kolkata'),
          scheduledTime: '00:02',
          scheduledAtUtc: new Date(Date.now() - 20 * 60 * 1000),
          careTimezone: 'Asia/Kolkata',
          label: 'Night Dose',
          status: 'PENDING',
        },
      });

      const [resA, resB] = await Promise.all([
        nurse1.post('/api/medication-records').send({
          scheduleId: liveSlot.id,
          clientRequestId: 'req-concurrent-1',
          medicationId: med.id,
          patientId: med.patientId,
          administrationStatus: 'GIVEN',
          cameraExceptionReason: 'Browser webcam blocked in test workstation.',
        }),
        nurse2.post('/api/medication-records').send({
          scheduleId: liveSlot.id,
          clientRequestId: 'req-concurrent-2',
          medicationId: med.id,
          patientId: med.patientId,
          administrationStatus: 'GIVEN',
        }),
      ]);

      const statuses = [resA.status, resB.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Network retry using same clientRequestId replays safely without creating duplicate
      const retryKey = resA.status === 201 ? 'req-concurrent-1' : 'req-concurrent-2';
      const replayRes = await nurse1.post('/api/medication-records').send({
        scheduleId: liveSlot.id,
        clientRequestId: retryKey,
        medicationId: med.id,
        patientId: med.patientId,
        administrationStatus: 'GIVEN',
      });
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.idempotentReplay).toBe(true);
    });
  });

  describe('Phase 3: Persistent Overdue Reminders & Authenticated SSE Sync', () => {
    it('delivers 5-minute repeating overdue & escalated reminders with fake clocks and stops on resolution', async () => {
      const baseMs = Date.now();
      const med = await prisma.medication.findFirst({
        where: { patientId: seeded.patients.sunitaPatient.id, isActive: true },
      });
      const slot = await prisma.medicationSchedule.create({
        data: {
          medicationId: med.id,
          patientId: med.patientId,
          familyId: med.familyId,
          scheduledDate: getTodayDateString(new Date(baseMs), 'Asia/Kolkata'),
          scheduledTime: '00:07',
          scheduledAtUtc: new Date(baseMs),
          careTimezone: 'Asia/Kolkata',
          label: 'Morning Dose',
          status: 'PENDING',
        },
      });

      // T+0: due notification generated once
      const t0 = await processDueAndOverdueReminders(new Date(baseMs));
      expect(t0.dueAlertsSent).toBeGreaterThanOrEqual(1);
      // Repeated call at T+0 must NOT duplicate due alert
      const t0Dup = await processDueAndOverdueReminders(new Date(baseMs + 30 * 1000));
      expect(t0Dup.dueAlertsSent).toBe(0);

      // T+5m, T+10m, T+15m -> 3 overdue reminders + escalation at #3
      const t5 = await processDueAndOverdueReminders(new Date(baseMs + 5 * 60 * 1000));
      expect(t5.overdueAlertsSent).toBeGreaterThanOrEqual(1);
      const t10 = await processDueAndOverdueReminders(new Date(baseMs + 10 * 60 * 1000));
      expect(t10.overdueAlertsSent).toBeGreaterThanOrEqual(1);
      const t15 = await processDueAndOverdueReminders(new Date(baseMs + 15 * 60 * 1000));
      expect(t15.escalatedCount).toBeGreaterThanOrEqual(1);

      // Verify persisted reminder state survives & increments cleanly
      const stateAfter = await prisma.medicationReminderState.findUnique({
        where: { scheduleId: slot.id },
      });
      expect(stateAfter.overdueAlertCount).toBe(3);
      expect(stateAfter.escalatedAt).toBeTruthy();

      // Recording the dose stops further alerts immediately
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const recRes = await nurseAgent.post('/api/medication-records').send({
        scheduleId: slot.id,
        medicationId: med.id,
        patientId: med.patientId,
        administrationStatus: 'GIVEN',
      });
      expect(recRes.status).toBe(201);

      const notifCountBeforeStop = await prisma.notification.count({
        where: { relatedEntityId: slot.id },
      });

      const t20 = await processDueAndOverdueReminders(new Date(baseMs + 20 * 60 * 1000));
      void t20;
      const notifCountAfterStop = await prisma.notification.count({
        where: { relatedEntityId: slot.id },
      });
      expect(notifCountAfterStop).toBe(notifCountBeforeStop);

      const resolvedState = await prisma.medicationReminderState.findUnique({
        where: { scheduleId: slot.id },
      });
      expect(resolvedState.resolvedAt).toBeTruthy();
    });

    it('isolates careEventBus missed-event recovery to authorized users only', () => {
      careEventBus.clearForTests();
      const evt1 = careEventBus.emitToUsers([seeded.users.familyPriya.id, seeded.users.nurseAnita.id], {
        type: 'MEDICATION_RECORDED',
        domain: 'medications',
        action: 'recorded',
        title: 'Test Event 1',
      });
      const evt2 = careEventBus.emitToUsers([seeded.users.familyPriya.id], {
        type: 'INVENTORY',
        domain: 'inventory',
        action: 'updated',
        title: 'Test Event 2',
      });

      const missedForNurse = careEventBus.getMissedEvents(seeded.users.nurseAnita.id, evt1.id);
      expect(missedForNurse.map((e) => e.id)).not.toContain(evt2.id);

      const missedForMeera = careEventBus.getMissedEvents(seeded.users.familyMeera.id, evt1.id);
      expect(missedForMeera).toHaveLength(0);
    });
  });

  describe('Phase 4-6: Adherence N/A & >25 Records, Audit Reversal, Future Appointments & Nurse Qualification', () => {
    it('returns N/A adherence when applicable doses = 0 and computes accurately beyond 25 records + after audit correction', async () => {
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const patRes = await priyaAgent.post('/api/patients').send({
        fullName: 'Adherence Zero Patient',
        relationship: 'Aunt',
        dateOfBirth: '1958-04-04',
        gender: 'Female',
        bloodGroup: 'Unknown / Not Recorded',
      });
      expect(patRes.status).toBe(201);
      const pid = patRes.body.data.patient.id;

      // Zero doses -> adherenceRate MUST be null ('N/A'), never 100%!
      const zeroAdherence = await computePatientAdherence(pid, { period: '30d' });
      expect(zeroAdherence.adherenceRate).toBeNull();
      expect(zeroAdherence.adherenceDisplay).toBe('N/A');

      // Create medication + 30 historical recorded doses (more than old take: 25 cap!)
      const invRes = await priyaAgent.post('/api/inventory').send({
        patientId: pid,
        medicineName: 'Test Statin',
        currentStock: 40,
        unit: 'tablets',
        lowStockThreshold: 5,
      });
      expect(invRes.status).toBe(201);
      const invId = invRes.body.data.item.id;

      const medRes = await priyaAgent.post(`/api/patients/${pid}/medications`).send({
        name: 'Test Statin',
        dosage: '10 mg',
        frequency: 'Once Daily',
        scheduledTimes: ['23:59'],
        inventoryItemId: invId,
        inventoryQuantityPerDose: 1,
      });
      expect(medRes.status).toBe(201);
      const medId = medRes.body.data.medication.id;

      // Insert 30 past scheduled doses & records (27 GIVEN, 3 NOT_GIVEN = 90%)
      for (let i = 1; i <= 30; i += 1) {
        const dt = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
        const dStr = getTodayDateString(dt, 'Asia/Kolkata');
        const st = i <= 27 ? 'GIVEN' : 'NOT_GIVEN';
        const sched = await prisma.medicationSchedule.create({
          data: {
            medicationId: medId,
            patientId: pid,
            familyId: seeded.families.sharmaFamily.id,
            scheduledDate: dStr,
            scheduledTime: '08:00',
            scheduledAtUtc: dt,
            careTimezone: 'Asia/Kolkata',
            status: st,
          },
        });
        await prisma.medicationRecord.create({
          data: {
            scheduleId: sched.id,
            medicationId: medId,
            patientId: pid,
            familyId: seeded.families.sharmaFamily.id,
            nurseUserId: seeded.users.nurseAnita.id,
            scheduledAt: dt,
            administrationStatus: st,
            effectiveStatus: st,
            reasonIfNotGiven: st === 'NOT_GIVEN' ? 'Test skip' : null,
            proofStatus: 'REPORTED_NO_PHOTO',
          },
        });
      }

      const fullAdh = await computePatientAdherence(pid, { period: '90d' });
      expect(fullAdh.denominator).toBe(30);
      expect(fullAdh.numerator).toBe(27);
      expect(fullAdh.adherenceRate).toBe(90);

      // Reconcile audit correction + inventory reversal
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const liveSlot = await prisma.medicationSchedule.findFirst({
        where: {
          medicationId: medId,
          scheduledDate: getTodayDateString(new Date(), 'Asia/Kolkata'),
          scheduledTime: '23:59',
        },
      });
      await prisma.medicationSchedule.update({
        where: { id: liveSlot.id },
        data: { scheduledAtUtc: new Date(Date.now() - 5 * 60 * 1000) },
      });

      const givenRes = await nurseAgent.post('/api/medication-records').send({
        scheduleId: liveSlot.id,
        medicationId: medId,
        patientId: pid,
        administrationStatus: 'GIVEN',
      });
      expect(givenRes.status).toBe(201);
      const invMid = await prisma.medicineInventory.findUnique({ where: { id: invId } });
      expect(invMid.currentStock).toBe(39);

      // Correct GIVEN -> NOT_GIVEN reverses stock back to 40 & updates effectiveStatus!
      const corrRes = await priyaAgent
        .post(`/api/medication-records/${givenRes.body.data.record.id}/corrections`)
        .send({
          actionType: 'CORRECTION',
          correctedStatus: 'NOT_GIVEN',
          reason: 'Dose was spat out; stock tablet unused.',
        });
      expect(corrRes.status).toBe(201);
      expect(corrRes.body.data.effectiveStatus).toBe('NOT_GIVEN');

      const invRestored = await prisma.medicineInventory.findUnique({ where: { id: invId } });
      expect(invRestored.currentStock).toBe(40);
    });

    it('warns on future appointment completion without confirmation and preserves nurse qualification accurately', async () => {
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const futureDate = '2027-01-15';
      const apptRes = await priyaAgent.post('/api/appointments').send({
        patientId: seeded.patients.rameshPatient.id,
        doctorName: 'Dr. Future Specialist',
        appointmentDate: futureDate,
        appointmentTime: '14:00',
      });
      expect(apptRes.status).toBe(201);
      const apptId = apptRes.body.data.appointment.id;

      // Without confirmFutureCompletion -> 400
      const unconfirmed = await priyaAgent.patch(`/api/appointments/${apptId}`).send({
        status: 'COMPLETED',
      });
      expect(unconfirmed.status).toBe(400);

      // With confirmFutureCompletion: true -> 200
      const confirmed = await priyaAgent.patch(`/api/appointments/${apptId}`).send({
        status: 'COMPLETED',
        confirmFutureCompletion: true,
      });
      expect(confirmed.status).toBe(200);

      // Nurse invitation with unspecified qualification keeps null instead of 'Registered Nurse (RN)'
      const invRes = await priyaAgent.post('/api/auth/invitations').send({
        email: 'new.nurse.noqual@example.com',
        role: 'NURSE',
      });
      expect(invRes.status).toBe(201);

      const nurseAgent = request.agent(app);
      const acceptRes = await nurseAgent.post('/api/auth/accept-invite').send({
        code: invRes.body.data.invitation.code,
        name: 'Nurse Deepa',
        password: 'Password@123',
      });
      expect(acceptRes.status).toBe(201);
      expect(acceptRes.body.data.user.nurseProfile.qualification).toBeNull();
      expect(acceptRes.body.data.user.nurseProfile.qualificationStatus).toBe('DECLARED');
    });
  });
});
