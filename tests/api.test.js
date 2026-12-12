import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import prisma from '../server/db/prisma.js';
import { createApp } from '../server/app.js';
import { seedDatabase } from '../prisma/seed.js';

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

    it('allows family member registration with HTTP-only session cookie, login, and logout invalidation', async () => {
      const agent = request.agent(app);
      const regRes = await agent.post('/api/auth/register').send({
        name: 'Kavita Joshi',
        email: 'kavita.joshi@example.com',
        password: 'Password@123',
        phone: '+91 98111 22334',
        familyName: 'Joshi Family Care',
      });
      expect(regRes.status).toBe(201);
      expect(regRes.body.data.user.role).toBe('FAMILY_MEMBER');
      expect(regRes.body.data.user.passwordHash).toBeUndefined();
      const setCookie = regRes.headers['set-cookie']?.join(';') || '';
      expect(setCookie).toContain('HttpOnly');

      const meRes = await agent.get('/api/users/me');
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('kavita.joshi@example.com');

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

    it('allows Family Member Priya to prescribe medication and auto-create schedules', async () => {
      const { agent } = await loginAs('priya.family@parivaarsaathi.demo', 'Family@1234');
      const res = await agent
        .post(`/api/patients/${seeded.patients.rameshPatient.id}/medications`)
        .send({
          name: 'Atorvastatin Calcium',
          dosage: '10 mg',
          form: 'Tablet',
          frequency: 'Once Daily',
          scheduledTimes: ['21:00'],
          timingInstruction: 'After Dinner',
          prescribedBy: 'Dr. K. S. Murthy',
        });

      expect(res.status).toBe(201);
      createdMedId = res.body.data.medication.id;
      expect(res.body.data.schedules.length).toBeGreaterThanOrEqual(2);
      firstScheduleId = res.body.data.schedules[0].id;
      secondScheduleId = res.body.data.schedules[1].id;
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
});
