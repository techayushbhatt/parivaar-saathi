import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import prisma from '../server/db/prisma.js';
import { createApp } from '../server/app.js';
import { seedDatabase } from '../prisma/seed.js';
import { getLatestTestOtp, validateDeliverableEmail } from '../server/services/emailService.js';
import { getCurrentTimeString, getTodayDateString } from '../server/utils/dates.js';

const app = createApp();
let seeded;

async function loginAs(email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  expect(res.body.data.user.passwordHash).toBeUndefined();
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

describe('Parivaar Saathi Backend API & RBAC', () => {
  describe('Authentication & Onboarding', () => {
    it('rejects unauthenticated access to protected endpoints', async () => {
      const res = await request(app).get('/api/users/me');
      expect(res.status).toBe(401);
      const famRes = await request(app).get('/api/families');
      expect(famRes.status).toBe(401);
    });

    it('blocks unrestricted public nurse and patient registration', async () => {
      const nurseRes = await request(app).post('/api/auth/register').send({
        name: 'Rogue Nurse',
        email: 'rogue.nurse@example.com',
        password: 'Password123!',
        role: 'NURSE',
      });
      expect(nurseRes.status).toBe(403);

      const patientRes = await request(app).post('/api/auth/register').send({
        name: 'Rogue Patient',
        email: 'rogue.patient@example.com',
        password: 'Password123!',
        role: 'PATIENT',
      });
      expect(patientRes.status).toBe(403);
    });

    it('blocks registration without OTP and rejects disposable or undeliverable email domains', async () => {
      const noOtpRes = await request(app).post('/api/auth/register').send({
        name: 'No Otp User',
        email: 'nootp@example.com',
        password: 'Password@123',
      });
      expect(noOtpRes.status).toBe(400);

      const disposableRes = await request(app).post('/api/auth/send-otp').send({
        email: 'throwaway@mailinator.com',
        purpose: 'REGISTER',
      });
      expect(disposableRes.status).toBe(400);
      expect(disposableRes.body.error.message).toMatch(/disposable/i);

      await expect(
        validateDeliverableEmail('fake@nonexistentdomain99999123.invalid', { checkMx: true })
      ).rejects.toThrow(/real deliverable email domain/i);
    });

    it('allows family member registration after real email OTP verification, login, logout, and OTP password reset', async () => {
      const agent = request.agent(app);

      const sendOtpRes = await agent.post('/api/auth/send-otp').send({
        email: 'kavita.joshi@example.com',
        purpose: 'REGISTER',
        name: 'Kavita Joshi',
      });
      expect(sendOtpRes.status).toBe(200);
      const sentEntry = getLatestTestOtp('kavita.joshi@example.com', 'REGISTER');
      expect(sentEntry?.otp).toMatch(/^\d{6}$/);

      // Wrong OTP is rejected
      const wrongOtpRes = await agent.post('/api/auth/verify-otp').send({
        email: 'kavita.joshi@example.com',
        otp: '000000',
        purpose: 'REGISTER',
      });
      expect(wrongOtpRes.status).toBe(400);

      // Verify OTP succeeds
      const verifyOtpRes = await agent.post('/api/auth/verify-otp').send({
        email: 'kavita.joshi@example.com',
        otp: sentEntry.otp,
        purpose: 'REGISTER',
      });
      expect(verifyOtpRes.status).toBe(200);
      expect(verifyOtpRes.body.data.verified).toBe(true);

      const regRes = await agent.post('/api/auth/register').send({
        name: 'Kavita Joshi',
        email: 'kavita.joshi@example.com',
        otp: sentEntry.otp,
        password: 'Password@123',
        phone: '+91 98111 22334',
        familyName: 'Joshi Family Care',
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.data.user.role).toBe('FAMILY_MEMBER');
      expect(regRes.body.data.user.emailVerified).toBe(true);
      expect(regRes.body.data.user.passwordHash).toBeUndefined();
      const setCookie = regRes.headers['set-cookie']?.join(';') || '';
      expect(setCookie).toContain('HttpOnly');

      const meRes = await agent.get('/api/users/me');
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('kavita.joshi@example.com');

      // Forgot-password OTP reset
      const resetSendRes = await request(app).post('/api/auth/send-otp').send({
        email: 'kavita.joshi@example.com',
        purpose: 'RESET_PASSWORD',
      });
      expect(resetSendRes.status).toBe(200);
      const resetEntry = getLatestTestOtp('kavita.joshi@example.com', 'RESET_PASSWORD');
      expect(resetEntry?.otp).toMatch(/^\d{6}$/);

      const resetDoneRes = await request(app).post('/api/auth/forgot-password/reset').send({
        email: 'kavita.joshi@example.com',
        otp: resetEntry.otp,
        newPassword: 'ResetPass@456',
      });
      expect(resetDoneRes.status).toBe(200);

      // Existing session invalidated after reset
      const afterResetMe = await agent.get('/api/users/me');
      expect(afterResetMe.status).toBe(401);

      // Old password rejected, new password accepted
      const oldLogin = await agent.post('/api/auth/login').send({
        email: 'kavita.joshi@example.com',
        password: 'Password@123',
      });
      expect(oldLogin.status).toBe(401);

      const newLogin = await agent.post('/api/auth/login').send({
        email: 'kavita.joshi@example.com',
        password: 'ResetPass@456',
      });
      expect(newLogin.status).toBe(200);

      const logoutRes = await agent.post('/api/auth/logout');
      expect(logoutRes.status).toBe(200);

      const afterLogout = await agent.get('/api/users/me');
      expect(afterLogout.status).toBe(401);
    });

    it('rejects invalid credentials and malformed inputs', async () => {
      const badPass = await request(app).post('/api/auth/login').send({
        email: 'priya.family@parivaarsaathi.demo',
        password: 'WrongPassword',
      });
      expect(badPass.status).toBe(401);

      const badEmail = await request(app).post('/api/auth/login').send({
        email: 'not-an-email',
        password: '',
      });
      expect(badEmail.status).toBe(400);
    });
  });

  describe('Role-Based Access Control & Cross-Family Isolation', () => {
    it('prevents Nurse Anita from accessing unassigned Nair family or patients', async () => {
      const { agent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');

      const famRes = await agent.get(`/api/families/${seeded.families.nairFamily.id}`);
      expect(famRes.status).toBe(403);

      const patRes = await agent.get(`/api/patients/${seeded.patients.lakshmiPatient.id}`);
      expect(patRes.status).toBe(403);

      const myFamiliesRes = await agent.get('/api/nurse/assignments');
      expect(myFamiliesRes.status).toBe(200);
      const activeFamilies = myFamiliesRes.body.data.assignments
        .filter((a) => a.status === 'ACTIVE')
        .map((a) => a.family.id);
      expect(activeFamilies).toContain(seeded.families.sharmaFamily.id);
      expect(activeFamilies).not.toContain(seeded.families.nairFamily.id);
    });

    it('prevents Family Member Meera from accessing Sharma family or patients', async () => {
      const { agent } = await loginAs('meera.family@parivaarsaathi.demo', 'Family@1234');
      const res = await agent.get(`/api/patients/${seeded.patients.rameshPatient.id}`);
      expect(res.status).toBe(403);
    });

    it('restricts Patient Ramesh to his own records and blocks prescription editing', async () => {
      const { agent } = await loginAs('ramesh.patient@parivaarsaathi.demo', 'Patient@1234');

      const ownRes = await agent.get(`/api/patients/${seeded.patients.rameshPatient.id}`);
      expect(ownRes.status).toBe(200);

      const otherRes = await agent.get(`/api/patients/${seeded.patients.sunitaPatient.id}`);
      expect(otherRes.status).toBe(403);

      const addMedRes = await agent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Self Prescribed',
          dosage: '10 mg',
          frequency: 'Once Daily',
          scheduledTimes: ['10:00'],
        });
      expect(addMedRes.status).toBe(403);
    });

    it('prevents Nurse from creating or modifying prescriptions', async () => {
      const { agent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');

      const createMedRes = await agent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Unauthorized Med',
          dosage: '25 mg',
          frequency: 'Once Daily',
          scheduledTimes: ['12:00'],
        });
      expect(createMedRes.status).toBe(403);
    });
  });

  describe('Medication Creation, Recording, Photo Upload & Audit Immutability', () => {
    let createdMedId;
    let firstScheduleId;
    let secondScheduleId;
    let recordedWithPhotoId;
    let attachmentId;

    it('allows Family Member Priya to prescribe medication and auto-create rolling schedules', async () => {
      const { agent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const nowTimeIst = getCurrentTimeString(new Date(), 'Asia/Kolkata');
      const todayIst = getTodayDateString(new Date(), 'Asia/Kolkata');

      const res = await agent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Atorvastatin Calcium',
          dosage: '10 mg',
          form: 'Tablet',
          frequency: 'Once Daily',
          scheduledTimes: [nowTimeIst],
          timingInstruction: 'After Dinner',
          prescribedBy: 'Dr. K. S. Murthy',
          startDate: todayIst,
          scheduleHorizonDays: 7,
        });

      expect(res.status).toBe(201);
      createdMedId = res.body.data.medication.id;
      expect(res.body.data.schedules.length).toBeGreaterThanOrEqual(7);
      firstScheduleId = res.body.data.schedules[0].id;
      secondScheduleId = res.body.data.schedules[1].id;

      // Creating a second past-eligible slot on today for NOT_GIVEN test
      const pastSlot = await prisma.medicationSchedule.create({
        data: {
          medicationId: createdMedId,
          patientId: seeded.patients.rameshPatient.id,
          familyId: seeded.families.sharmaFamily.id,
          scheduledDate: todayIst,
          scheduledTime: '00:01',
          scheduledAtUtc: new Date(Date.now() - 2 * 60 * 60 * 1000),
          careTimezone: 'Asia/Kolkata',
          label: 'Night Dose',
          status: 'PENDING',
        },
      });
      // Future dose (tomorrow) must be rejected before early window
      const futureSlotRes = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234').then(
        ({ agent: nAgent }) =>
          nAgent.post('/api/medication-records').send({
            scheduleId: secondScheduleId,
            medicationId: createdMedId,
            patientId: seeded.patients.rameshPatient.id,
            administrationStatus: 'GIVEN',
          })
      );
      expect(futureSlotRes.status).toBe(400);
      expect(futureSlotRes.body.error.code).toBe('DOSE_NOT_YET_ELIGIBLE');
      secondScheduleId = pastSlot.id;
    });

    it('requires a reason when Nurse marks a dose as Not Given', async () => {
      const { agent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const res = await agent.post('/api/medication-records').send({
        scheduleId: firstScheduleId,
        medicationId: createdMedId,
        patientId: seeded.patients.rameshPatient.id,
        administrationStatus: 'NOT_GIVEN',
        reasonIfNotGiven: '',
      });
      expect(res.status).toBe(400);
    });

    it('rejects unsupported file uploads on medication recording', async () => {
      const { agent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const res = await agent
        .post('/api/medication-records')
        .field('scheduleId', firstScheduleId)
        .field('medicationId', createdMedId)
        .field('patientId', seeded.patients.rameshPatient.id)
        .field('administrationStatus', 'GIVEN')
        .attach('photo', Buffer.from('not-an-image'), {
          filename: 'malicious.txt',
          contentType: 'text/plain',
        });
      expect(res.status).toBe(400);
    });

    it('records Given dose with supporting JPEG photo, prevents duplicate submission, and protects attachment access', async () => {
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');

      // Minimal valid JPEG buffer header
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
      const res = await nurseAgent
        .post('/api/medication-records')
        .field('scheduleId', firstScheduleId)
        .field('medicationId', createdMedId)
        .field('patientId', seeded.patients.rameshPatient.id)
        .field('administrationStatus', 'GIVEN')
        .field('notes', 'Verified strip before administration.')
        .attach('photo', fakeJpeg, {
          filename: 'dose-photo.jpg',
          contentType: 'image/jpeg',
        });

      expect(res.status).toBe(201);
      recordedWithPhotoId = res.body.data.record.id;
      expect(res.body.data.record.proofStatus).toBe('PHOTO_CAPTURED');
      expect(res.body.data.record.attachments).toHaveLength(1);
      attachmentId = res.body.data.record.attachments[0].id;

      // Duplicate submission blocked
      const dupRes = await nurseAgent.post('/api/medication-records').send({
        scheduleId: firstScheduleId,
        medicationId: createdMedId,
        patientId: seeded.patients.rameshPatient.id,
        administrationStatus: 'GIVEN',
      });
      expect(dupRes.status).toBe(409);

      // Authorized family member can view attachment
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const attOk = await priyaAgent.get(`/api/attachments/${attachmentId}`);
      expect(attOk.status).toBe(200);

      // Unrelated family member gets 403
      const { agent: meeraAgent } = await loginAs('meera.family@parivaarsaathi.demo', 'Family@1234');
      const attForbidden = await meeraAgent.get(`/api/attachments/${attachmentId}`);
      expect(attForbidden.status).toBe(403);
    });

    it('records Not Given with reason and appends audit correction without overwriting original record', async () => {
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const notGivenRes = await nurseAgent.post('/api/medication-records').send({
        scheduleId: secondScheduleId,
        medicationId: createdMedId,
        patientId: seeded.patients.rameshPatient.id,
        administrationStatus: 'NOT_GIVEN',
        reasonIfNotGiven: 'Patient sleeping; deferred per caregiver instruction.',
      });
      expect(notGivenRes.status).toBe(201);
      expect(notGivenRes.body.data.record.proofStatus).toBe('REPORTED_NO_PHOTO');

      const auditRes = await nurseAgent
        .post(`/api/medication-records/${recordedWithPhotoId}/corrections`)
        .send({
          actionType: 'CORRECTION',
          correctedNotes: 'Correction note: batch number verified as B-402.',
          reason: 'Adding missed batch number observation.',
        });
      expect(auditRes.status).toBe(201);

      const checkRecord = await nurseAgent.get(`/api/medication-records/${recordedWithPhotoId}`);
      expect(checkRecord.status).toBe(200);
      expect(checkRecord.body.data.record.administrationStatus).toBe('GIVEN');
      expect(checkRecord.body.data.record.notes).toBe('Verified strip before administration.');
      expect(checkRecord.body.data.record.proofStatus).toBe('NEEDS_REVIEW');
      expect(checkRecord.body.data.record.audits.length).toBe(2);
    });
  });

  describe('Care Tasks, Appointments, Complaints, Inventory, and Messaging Permissions', () => {
    it('creates & updates care task, appointment, complaint, inventory, and restricts messaging', async () => {
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const { agent: meeraAgent } = await loginAs('meera.family@parivaarsaathi.demo', 'Family@1234');

      // Care Task
      const taskRes = await priyaAgent.post('/api/care-tasks').send({
        patientId: seeded.patients.rameshPatient.id,
        title: 'Afternoon Hydration Check',
        category: 'Meal/Nutrition',
        scheduledDate: '2026-12-13',
        scheduledTime: '15:00',
        priority: 'MEDIUM',
      });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data.task.id;

      const taskUpdate = await nurseAgent.patch(`/api/care-tasks/${taskId}`).send({
        status: 'COMPLETED',
        completionNotes: 'Completed smoothly.',
      });
      expect(taskUpdate.status).toBe(200);
      expect(taskUpdate.body.data.task.status).toBe('COMPLETED');

      // Appointment
      const apptRes = await priyaAgent.post('/api/appointments').send({
        patientId: seeded.patients.rameshPatient.id,
        doctorName: 'Dr. S. Rao',
        appointmentDate: '2026-12-18',
        appointmentTime: '10:00',
        appointmentType: 'IN_PERSON',
      });
      expect(apptRes.status).toBe(201);

      // Complaint
      const compRes = await priyaAgent.post('/api/complaints').send({
        patientId: seeded.patients.rameshPatient.id,
        title: 'Need extra blood pressure log sheet',
        category: 'CARE_QUALITY',
        description: 'Current log sheet is nearly full.',
        priority: 'LOW',
      });
      expect(compRes.status).toBe(201);
      expect(compRes.body.data.complaint.status).toBe('SUBMITTED');

      const compUpdate = await nurseAgent
        .patch(`/api/complaints/${compRes.body.data.complaint.id}`)
        .send({ status: 'RESOLVED', resolutionNotes: 'Provided new log sheet.' });
      expect(compUpdate.status).toBe(200);
      expect(compUpdate.body.data.complaint.status).toBe('RESOLVED');

      // Conversation & unauthorized access check
      const convRes = await priyaAgent.post('/api/conversations').send({
        patientId: seeded.patients.rameshPatient.id,
        subject: 'BP Sheet Follow-up',
        initialMessage: 'Hi Anita, please bring a new chart tomorrow.',
      });
      expect(convRes.status).toBe(201);
      const convId = convRes.body.data.conversation.id;

      const nurseMsg = await nurseAgent.post('/api/messages').send({
        conversationId: convId,
        body: 'Sure, packed it for tomorrow morning.',
      });
      expect(nurseMsg.status).toBe(201);

      const unauthorizedRead = await meeraAgent.get(`/api/messages?conversationId=${convId}`);
      expect(unauthorizedRead.status).toBe(403);
    });
  });

  describe('Vitals, Auto-Inventory Deduction, Co-Caregivers & Account Deactivation', () => {
    it('auto-deducts linked medicine inventory on GIVEN dose and records vitals with RBAC', async () => {
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const { agent: nurseAgent } = await loginAs('anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
      const { agent: rameshAgent } = await loginAs('ramesh.patient@parivaarsaathi.demo', 'Patient@1234');

      // Check initial Metformin stock (6 tablets in seed)
      const invBefore = await priyaAgent.get('/api/inventory');
      const metBefore = invBefore.body.data.items.find(
        (i) => i.medicineName === 'Metformin Hydrochloride'
      );
      expect(metBefore.currentStock).toBe(6);

      // Explicitly link medication to inventory item and create an eligible schedule slot
      await priyaAgent.patch(`/api/medications/${metBefore.medicationId}`).send({
        inventoryItemId: metBefore.id,
        inventoryQuantityPerDose: 1,
      });

      const eligibleSched = await prisma.medicationSchedule.create({
        data: {
          medicationId: metBefore.medicationId,
          patientId: seeded.patients.rameshPatient.id,
          familyId: seeded.families.sharmaFamily.id,
          scheduledDate: getTodayDateString(new Date(), 'Asia/Kolkata'),
          scheduledTime: '00:05',
          scheduledAtUtc: new Date(Date.now() - 60 * 60 * 1000),
          careTimezone: 'Asia/Kolkata',
          label: 'Morning Dose',
          status: 'PENDING',
        },
      });

      // Nurse records eligible GIVEN dose -> auto-decrements stock to 5
      const recRes = await nurseAgent.post('/api/medication-records').send({
        scheduleId: eligibleSched.id,
        medicationId: metBefore.medicationId,
        patientId: seeded.patients.rameshPatient.id,
        administrationStatus: 'GIVEN',
        notes: 'Auto-deduct stock test',
      });
      expect(recRes.status).toBe(201);

      const invAfter = await priyaAgent.get('/api/inventory');
      const metAfter = invAfter.body.data.items.find(
        (i) => i.medicineName === 'Metformin Hydrochloride'
      );
      expect(metAfter.currentStock).toBe(5);
      expect(metAfter.transactions.some((t) => t.type === 'DEDUCTION')).toBe(true);

      // Vitals: Nurse logs BP & Sugar; Patient reads own vitals; Patient blocked from POST
      const vitalRes = await nurseAgent.post('/api/vitals').send({
        patientId: seeded.patients.rameshPatient.id,
        systolicBp: 124,
        diastolicBp: 80,
        bloodSugar: 112,
        pulseRate: 74,
        spo2: 98,
        notes: 'Stable morning vitals',
      });
      expect(vitalRes.status).toBe(201);

      const patientVitals = await rameshAgent.get(
        `/api/vitals?patientId=${seeded.patients.rameshPatient.id}`
      );
      expect(patientVitals.status).toBe(200);
      expect(patientVitals.body.data.vitals.length).toBeGreaterThanOrEqual(1);

      const patientPostBlocked = await rameshAgent.post('/api/vitals').send({
        patientId: seeded.patients.rameshPatient.id,
        pulseRate: 72,
      });
      expect(patientPostBlocked.status).toBe(403);
    });

    it('supports co-caregiver invitation acceptance and soft account deactivation', async () => {
      const { agent: priyaAgent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');

      // Invite co-caregiver
      const invRes = await priyaAgent.post('/api/auth/invitations').send({
        email: 'rohan.cocare@example.com',
        role: 'FAMILY_MEMBER',
      });
      expect(invRes.status).toBe(201);
      const code = invRes.body.data.invitation.code;

      const coAgent = request.agent(app);
      const acceptRes = await coAgent.post('/api/auth/accept-invite').send({
        code,
        name: 'Rohan Sharma',
        password: 'Password@123',
        phone: '+91 98765 99999',
      });
      expect(acceptRes.status).toBe(201);
      expect(acceptRes.body.data.user.role).toBe('FAMILY_MEMBER');

      // Co-caregiver can access shared family patients
      const patRes = await coAgent.get(`/api/patients/${seeded.patients.rameshPatient.id}`);
      expect(patRes.status).toBe(200);

      // Co-caregiver deactivates own account
      const deactRes = await coAgent.post('/api/users/me/deactivate').send({
        currentPassword: 'Password@123',
      });
      expect(deactRes.status).toBe(200);

      // Subsequent /users/me fails (401) and login fails (403)
      const meAfter = await coAgent.get('/api/users/me');
      expect(meAfter.status).toBe(401);

      const loginAfter = await request(app).post('/api/auth/login').send({
        email: 'rohan.cocare@example.com',
        password: 'Password@123',
      });
      expect(loginAfter.status).toBe(403);
    });
  });
});
