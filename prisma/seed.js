import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../server/utils/crypto.js';
import {
  combineDateAndTime,
  getRelativeDateString,
  getTimeLabel,
  getTodayDateString,
} from '../server/utils/dates.js';

const prisma = new PrismaClient();

export async function seedDatabase() {
  if (
    process.env.NODE_ENV === 'test' &&
    !(process.env.DATABASE_URL || '').includes('test.db')
  ) {
    throw new Error(
      'SAFETY GUARD: seedDatabase() in test mode refused to run against a non-test DATABASE_URL.'
    );
  }
  const today = getTodayDateString();
  const yesterday = getRelativeDateString(-1);
  const tomorrow = getRelativeDateString(1);
  const nextWeek = getRelativeDateString(5);

  // Clear existing data in safe dependency order for deterministic local demo seed
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.recordAudit.deleteMany();
  await prisma.recordAttachment.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.medicationRecord.deleteMany();
  await prisma.medicationReminderState.deleteMany();
  await prisma.medicationSchedule.deleteMany();
  await prisma.medicineInventory.deleteMany();
  await prisma.medicationAudit.deleteMany();
  await prisma.medication.deleteMany();
  await prisma.careTask.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.complaint.deleteMany();
  await prisma.reminder.deleteMany();
  await prisma.patientVital.deleteMany();
  await prisma.familyMembership.deleteMany();
  await prisma.nurseAssignment.deleteMany();
  await prisma.familyPatient.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.emailOtp.deleteMany();
  await prisma.session.deleteMany();
  await prisma.patientProfile.deleteMany();
  await prisma.nurseProfile.deleteMany();
  await prisma.familyProfile.deleteMany();
  await prisma.user.deleteMany();

  const nursePassword = await hashPassword('Nurse@1234');
  const familyPassword = await hashPassword('Family@1234');
  const patientPassword = await hashPassword('Patient@1234');

  // 1. Users
  const nurseAnita = await prisma.user.create({
    data: {
      name: 'Anita Deshmukh',
      email: 'anita.nurse@parivaarsaathi.demo',
      passwordHash: nursePassword,
      role: 'NURSE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98201 11223',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'medium', emailAlerts: false }),
    },
  });

  const nurseVikram = await prisma.user.create({
    data: {
      name: 'Vikram Patel',
      email: 'vikram.nurse@parivaarsaathi.demo',
      passwordHash: nursePassword,
      role: 'NURSE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98201 44556',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'medium' }),
    },
  });

  const familyPriya = await prisma.user.create({
    data: {
      name: 'Priya Sharma',
      email: 'priya.family@parivaarsaathi.demo',
      passwordHash: familyPassword,
      role: 'FAMILY_MEMBER',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98765 43210',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'medium' }),
    },
  });

  const familyMeera = await prisma.user.create({
    data: {
      name: 'Meera Nair',
      email: 'meera.family@parivaarsaathi.demo',
      passwordHash: familyPassword,
      role: 'FAMILY_MEMBER',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98450 22334',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'medium' }),
    },
  });

  const patientRameshUser = await prisma.user.create({
    data: {
      name: 'Ramesh Sharma',
      email: 'ramesh.patient@parivaarsaathi.demo',
      passwordHash: patientPassword,
      role: 'PATIENT',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98765 43212',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'large', highContrast: false }),
    },
  });

  const patientLakshmiUser = await prisma.user.create({
    data: {
      name: 'Lakshmi Nair',
      email: 'lakshmi.patient@parivaarsaathi.demo',
      passwordHash: patientPassword,
      role: 'PATIENT',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      phone: '+91 98450 77889',
      preferences: JSON.stringify({ theme: 'light', fontSize: 'large' }),
    },
  });

  // 2. Role Profiles
  const nurseAnitaProfile = await prisma.nurseProfile.create({
    data: {
      userId: nurseAnita.id,
      licenseNumber: 'INC-MH-2018-4491',
      qualification: 'B.Sc Nursing, Registered Nurse (RN)',
      specialization: 'Geriatric & Chronic Disease Home Care',
      shiftPreference: 'Morning & Evening Rounds',
      yearsExperience: 7,
      bio: 'Specialized in elderly diabetes, hypertension monitoring, and post-hospital recovery.',
    },
  });

  const nurseVikramProfile = await prisma.nurseProfile.create({
    data: {
      userId: nurseVikram.id,
      licenseNumber: 'INC-KA-2020-8120',
      qualification: 'GNM, Registered Nurse',
      specialization: 'Cardiac & Mobility Rehabilitation',
      shiftPreference: 'Day Shift',
      yearsExperience: 5,
      bio: 'Focused on cardiac medication adherence and physiotherapy assistance.',
    },
  });

  const sharmaFamily = await prisma.familyProfile.create({
    data: {
      userId: familyPriya.id,
      familyName: 'Sharma Family Circle',
      familyCode: 'FAM-SHARMA26',
      address: '42 Indiranagar 2nd Stage',
      city: 'Bengaluru',
      emergencyNotes: 'Primary caregiver Priya lives 10 mins away. Spare keys with building security.',
    },
  });

  const nairFamily = await prisma.familyProfile.create({
    data: {
      userId: familyMeera.id,
      familyName: 'Nair Family Circle',
      familyCode: 'FAM-NAIR26',
      address: '18 Koramangala 4th Block',
      city: 'Bengaluru',
      emergencyNotes: 'Use intercom #402 upon arrival.',
    },
  });

  // 3. Patients & Multi-patient / Family Links
  const rameshPatient = await prisma.patientProfile.create({
    data: {
      userId: patientRameshUser.id,
      fullName: 'Ramesh Sharma',
      dateOfBirth: '1954-04-15',
      gender: 'Male',
      bloodGroup: 'B+',
      contactNumber: '+91 98765 43212',
      medicalConditions: JSON.stringify([
        'Type 2 Diabetes Mellitus',
        'Essential Hypertension',
        'Mild Osteoarthritis',
      ]),
      allergies: JSON.stringify(['Penicillin', 'Sulfa drugs']),
      emergencyContactName: 'Priya Sharma',
      emergencyContactRelation: 'Daughter',
      emergencyContactPhone: '+91 98765 43210',
      primaryDoctorName: 'Dr. K. S. Murthy',
      primaryDoctorClinic: 'Apollo Medical Centre, Bengaluru',
      primaryDoctorPhone: '+91 80 2525 1234',
      notes: 'Requires fasting blood glucose check before breakfast. Uses walking cane.',
    },
  });

  const sunitaPatient = await prisma.patientProfile.create({
    data: {
      fullName: 'Sunita Sharma',
      dateOfBirth: '1957-09-22',
      gender: 'Female',
      bloodGroup: 'O+',
      contactNumber: '+91 98765 43219',
      medicalConditions: JSON.stringify(['Hypothyroidism', 'Vitamin D Deficiency']),
      allergies: JSON.stringify(['Aspirin']),
      emergencyContactName: 'Priya Sharma',
      emergencyContactRelation: 'Daughter',
      emergencyContactPhone: '+91 98765 43210',
      primaryDoctorName: 'Dr. Kavita Rao',
      primaryDoctorClinic: 'Manipal Clinic, Bengaluru',
      primaryDoctorPhone: '+91 80 2502 4444',
      notes: 'Thyroid tablet must be taken on an empty stomach 30 minutes before breakfast.',
    },
  });

  const lakshmiPatient = await prisma.patientProfile.create({
    data: {
      userId: patientLakshmiUser.id,
      fullName: 'Lakshmi Nair',
      dateOfBirth: '1949-11-03',
      gender: 'Female',
      bloodGroup: 'A+',
      contactNumber: '+91 98450 77889',
      medicalConditions: JSON.stringify(['Atrial Fibrillation', 'Mild Cataract']),
      allergies: JSON.stringify(['None known']),
      emergencyContactName: 'Meera Nair',
      emergencyContactRelation: 'Daughter',
      emergencyContactPhone: '+91 98450 22334',
      primaryDoctorName: 'Dr. Arvind Menon',
      primaryDoctorClinic: 'Fortis Heart Care, Bengaluru',
      primaryDoctorPhone: '+91 80 6621 4444',
      notes: 'Monitor resting pulse before administering beta-blocker.',
    },
  });

  await prisma.familyPatient.createMany({
    data: [
      { familyId: sharmaFamily.id, patientId: rameshPatient.id, relationship: 'Father', isPrimary: true },
      { familyId: sharmaFamily.id, patientId: sunitaPatient.id, relationship: 'Mother', isPrimary: false },
      { familyId: nairFamily.id, patientId: lakshmiPatient.id, relationship: 'Mother', isPrimary: true },
    ],
  });

  // 4. Nurse Assignments (Anita assigned to Sharma ONLY? Wait: Anita assigned to Sharma; Vikram assigned to Nair -> clean cross-family isolation test!)
  await prisma.nurseAssignment.create({
    data: {
      nurseId: nurseAnitaProfile.id,
      familyId: sharmaFamily.id,
      assignedByUserId: familyPriya.id,
      status: 'ACTIVE',
      shiftLabel: 'Morning & Evening Rounds',
      notes: 'Primary assigned home care nurse for Ramesh & Sunita Sharma.',
    },
  });

  await prisma.nurseAssignment.create({
    data: {
      nurseId: nurseVikramProfile.id,
      familyId: nairFamily.id,
      assignedByUserId: familyMeera.id,
      status: 'ACTIVE',
      shiftLabel: 'Day Shift',
      notes: 'Assigned to Nair Family Circle.',
    },
  });

  // Historical inactive assignment for Sharma family (proves assignment history preservation!)
  await prisma.nurseAssignment.create({
    data: {
      nurseId: nurseVikramProfile.id,
      familyId: sharmaFamily.id,
      assignedByUserId: familyPriya.id,
      status: 'INACTIVE',
      shiftLabel: 'Relief Shift (Completed)',
      notes: 'Temporary weekend coverage completed.',
      assignedAt: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000),
      endedAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
    },
  });

  // 5. Medications & Schedules
  const medMetformin = await prisma.medication.create({
    data: {
      patientId: rameshPatient.id,
      familyId: sharmaFamily.id,
      name: 'Metformin Hydrochloride',
      dosage: '500 mg',
      form: 'Tablet',
      frequency: 'Twice Daily',
      scheduledTimes: JSON.stringify(['08:30', '20:30']),
      timingInstruction: 'After Food',
      prescribedBy: 'Dr. K. S. Murthy',
      prescriptionRef: 'RX-APO-2026-101',
      startDate: getRelativeDateString(-30),
      notes: 'Check blood sugar if feeling dizzy.',
      createdByUserId: familyPriya.id,
    },
  });

  const medAmlodipine = await prisma.medication.create({
    data: {
      patientId: rameshPatient.id,
      familyId: sharmaFamily.id,
      name: 'Amlodipine Besylate',
      dosage: '5 mg',
      form: 'Tablet',
      frequency: 'Once Daily',
      scheduledTimes: JSON.stringify(['09:00']),
      timingInstruction: 'After Breakfast',
      prescribedBy: 'Dr. K. S. Murthy',
      prescriptionRef: 'RX-APO-2026-101',
      startDate: getRelativeDateString(-30),
      notes: 'Record BP reading before administration.',
      createdByUserId: familyPriya.id,
    },
  });

  const medThyroxine = await prisma.medication.create({
    data: {
      patientId: sunitaPatient.id,
      familyId: sharmaFamily.id,
      name: 'Levothyroxine Sodium',
      dosage: '50 mcg',
      form: 'Tablet',
      frequency: 'Once Daily',
      scheduledTimes: JSON.stringify(['07:00']),
      timingInstruction: 'Empty Stomach',
      prescribedBy: 'Dr. Kavita Rao',
      prescriptionRef: 'RX-MAN-2026-044',
      startDate: getRelativeDateString(-45),
      notes: 'Wait 30 minutes before tea or breakfast.',
      createdByUserId: familyPriya.id,
    },
  });

  const medBisoprolol = await prisma.medication.create({
    data: {
      patientId: lakshmiPatient.id,
      familyId: nairFamily.id,
      name: 'Bisoprolol Fumarate',
      dosage: '2.5 mg',
      form: 'Tablet',
      frequency: 'Once Daily',
      scheduledTimes: JSON.stringify(['08:00']),
      timingInstruction: 'After Breakfast',
      prescribedBy: 'Dr. Arvind Menon',
      prescriptionRef: 'RX-FOR-2026-778',
      startDate: getRelativeDateString(-20),
      createdByUserId: familyMeera.id,
    },
  });

  // Create schedules for yesterday, today, tomorrow
  const scheduleDefs = [
    { med: medMetformin, date: yesterday, time: '08:30', status: 'GIVEN' },
    { med: medMetformin, date: yesterday, time: '20:30', status: 'NOT_GIVEN' },
    { med: medMetformin, date: today, time: '08:30', status: 'PENDING' },
    { med: medMetformin, date: today, time: '20:30', status: 'PENDING' },
    { med: medMetformin, date: tomorrow, time: '08:30', status: 'PENDING' },
    { med: medAmlodipine, date: yesterday, time: '09:00', status: 'GIVEN' },
    { med: medAmlodipine, date: today, time: '09:00', status: 'PENDING' },
    { med: medAmlodipine, date: tomorrow, time: '09:00', status: 'PENDING' },
    { med: medThyroxine, date: today, time: '07:00', status: 'PENDING' },
    { med: medThyroxine, date: tomorrow, time: '07:00', status: 'PENDING' },
    { med: medBisoprolol, date: today, time: '08:00', status: 'PENDING' },
  ];

  const createdSchedules = [];
  for (const s of scheduleDefs) {
    const row = await prisma.medicationSchedule.create({
      data: {
        medicationId: s.med.id,
        patientId: s.med.patientId,
        familyId: s.med.familyId,
        scheduledDate: s.date,
        scheduledTime: s.time,
        scheduledAtUtc: combineDateAndTime(s.date, s.time, 'Asia/Kolkata'),
        careTimezone: 'Asia/Kolkata',
        label: getTimeLabel(s.time),
        status: s.status,
      },
    });
    createdSchedules.push(row);
  }

  // 6. Medication Records + Audit Events (Yesterday's records)
  const rec1 = await prisma.medicationRecord.create({
    data: {
      scheduleId: createdSchedules[0].id,
      medicationId: medMetformin.id,
      patientId: rameshPatient.id,
      familyId: sharmaFamily.id,
      nurseUserId: nurseAnita.id,
      scheduledAt: combineDateAndTime(yesterday, '08:30'),
      recordedAt: combineDateAndTime(yesterday, '08:35'),
      administrationStatus: 'GIVEN',
      effectiveStatus: 'GIVEN',
      careTimezone: 'Asia/Kolkata',
      notes: 'Taken comfortably after breakfast with warm water.',
      proofStatus: 'REPORTED_NO_PHOTO',
    },
  });

  await prisma.recordAudit.create({
    data: {
      medicationRecordId: rec1.id,
      actorUserId: nurseAnita.id,
      actionType: 'CREATED',
      correctedStatus: 'GIVEN',
      correctedNotes: 'Taken comfortably after breakfast with warm water.',
      reason: 'Initial medication administration record submitted.',
    },
  });

  const rec2 = await prisma.medicationRecord.create({
    data: {
      scheduleId: createdSchedules[1].id,
      medicationId: medMetformin.id,
      patientId: rameshPatient.id,
      familyId: sharmaFamily.id,
      nurseUserId: nurseAnita.id,
      scheduledAt: combineDateAndTime(yesterday, '20:30'),
      recordedAt: combineDateAndTime(yesterday, '20:42'),
      administrationStatus: 'NOT_GIVEN',
      effectiveStatus: 'NOT_GIVEN',
      careTimezone: 'Asia/Kolkata',
      reasonIfNotGiven: 'Patient felt mild nausea after dinner; family advised holding evening dose and monitoring.',
      notes: 'Reported to Priya Sharma by phone.',
      proofStatus: 'NEEDS_REVIEW',
    },
  });

  await prisma.recordAudit.createMany({
    data: [
      {
        medicationRecordId: rec2.id,
        actorUserId: nurseAnita.id,
        actionType: 'CREATED',
        correctedStatus: 'NOT_GIVEN',
        correctedReason: 'Patient felt mild nausea after dinner; family advised holding evening dose and monitoring.',
        reason: 'Initial medication administration record submitted.',
      },
      {
        medicationRecordId: rec2.id,
        actorUserId: familyPriya.id,
        actionType: 'STATUS_REVIEW',
        correctedNotes: 'Confirmed with Dr. Murthy during follow-up call; resume morning dose normally.',
        reason: 'Family review note attached without modifying original record.',
      },
    ],
  });

  // 7. Care Tasks
  await prisma.careTask.createMany({
    data: [
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        assignedNurseUserId: nurseAnita.id,
        createdByUserId: familyPriya.id,
        title: 'Fasting Blood Glucose & BP Check',
        category: 'Vital Check',
        description: 'Log glucometer reading and morning blood pressure before breakfast.',
        scheduledDate: today,
        scheduledTime: '07:45',
        status: 'PENDING',
        priority: 'HIGH',
      },
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        assignedNurseUserId: nurseAnita.id,
        createdByUserId: familyPriya.id,
        title: 'Assisted Evening Walk (15 mins)',
        category: 'Mobility',
        description: 'Gentle corridor/terrace walk with walking cane support.',
        scheduledDate: today,
        scheduledTime: '17:30',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
      },
      {
        familyId: sharmaFamily.id,
        patientId: sunitaPatient.id,
        assignedNurseUserId: nurseAnita.id,
        createdByUserId: familyPriya.id,
        title: 'Hydration & Vitamin D Reminder',
        category: 'Meal/Nutrition',
        description: 'Ensure morning water intake and balanced breakfast.',
        scheduledDate: tomorrow,
        scheduledTime: '09:30',
        status: 'PENDING',
        priority: 'LOW',
      },
      {
        familyId: nairFamily.id,
        patientId: lakshmiPatient.id,
        assignedNurseUserId: nurseVikram.id,
        createdByUserId: familyMeera.id,
        title: 'Resting Pulse & ECG Patch Check',
        category: 'Vital Check',
        description: 'Check radial pulse rate for 60 seconds.',
        scheduledDate: today,
        scheduledTime: '08:00',
        status: 'PENDING',
        priority: 'HIGH',
      },
    ],
  });

  // 8. Appointments
  await prisma.appointment.createMany({
    data: [
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        createdByUserId: familyPriya.id,
        doctorName: 'Dr. K. S. Murthy',
        specialty: 'Diabetology & Internal Medicine',
        clinicOrLocation: 'Apollo Medical Centre, Indiranagar',
        appointmentDate: tomorrow,
        appointmentTime: '11:00',
        appointmentType: 'FOLLOW_UP',
        status: 'SCHEDULED',
        notes: 'Carry latest HbA1c lab report and 7-day BP log.',
      },
      {
        familyId: sharmaFamily.id,
        patientId: sunitaPatient.id,
        createdByUserId: familyPriya.id,
        doctorName: 'Dr. Kavita Rao',
        specialty: 'Endocrinology',
        clinicOrLocation: 'Video Teleconsultation',
        appointmentDate: nextWeek,
        appointmentTime: '16:30',
        appointmentType: 'TELECONSULTATION',
        status: 'SCHEDULED',
        notes: 'Quarterly TSH level review.',
      },
      {
        familyId: nairFamily.id,
        patientId: lakshmiPatient.id,
        createdByUserId: familyMeera.id,
        doctorName: 'Dr. Arvind Menon',
        specialty: 'Cardiology',
        clinicOrLocation: 'Fortis Heart Care',
        appointmentDate: tomorrow,
        appointmentTime: '10:30',
        appointmentType: 'IN_PERSON',
        status: 'SCHEDULED',
        notes: 'Routine cardiac follow-up.',
      },
    ],
  });

  // 9. Complaints & Reminders
  await prisma.complaint.createMany({
    data: [
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        submittedByUserId: familyPriya.id,
        assignedToUserId: nurseAnita.id,
        title: 'Evening dose delayed by 40 minutes on Tuesday',
        category: 'SCHEDULING',
        description: 'Requesting closer adherence to 8:30 PM Metformin window so sleep schedule is not disturbed.',
        priority: 'MEDIUM',
        status: 'IN_PROGRESS',
        resolutionNotes: 'Nurse Anita adjusted evening round order to prioritize Sharma residence at 8:25 PM.',
      },
      {
        familyId: sharmaFamily.id,
        patientId: sunitaPatient.id,
        submittedByUserId: familyPriya.id,
        title: 'Update glucometer strip stock alert threshold',
        category: 'OTHER',
        description: 'Please notify family whenever strips drop below 15 units.',
        priority: 'LOW',
        status: 'RESOLVED',
        resolutionNotes: 'Inventory low-stock threshold updated.',
      },
    ],
  });

  await prisma.reminder.createMany({
    data: [
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        createdByUserId: familyPriya.id,
        title: 'Refill Metformin 500mg strip before weekend',
        description: 'Only 6 tablets remaining in home medicine box.',
        remindDate: today,
        remindTime: '18:00',
        category: 'INVENTORY',
        isCompleted: false,
      },
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        createdByUserId: familyPriya.id,
        title: 'Print HbA1c blood test report for Apollo visit',
        description: 'Keep folder ready near entrance table.',
        remindDate: tomorrow,
        remindTime: '09:00',
        category: 'APPOINTMENT',
        isCompleted: false,
      },
    ],
  });

  // 10. Medicine Inventory
  await prisma.medicineInventory.createMany({
    data: [
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        medicationId: medMetformin.id,
        medicineName: 'Metformin Hydrochloride',
        dosage: '500 mg',
        currentStock: 6,
        unit: 'tablets',
        lowStockThreshold: 10,
        expiryDate: '2027-06-30',
        pharmacyName: 'Apollo Pharmacy (1mg Reference)',
        externalPharmacyUrl: 'https://www.1mg.com/search/all?name=Metformin%20500',
        notes: 'Low stock — needs refill soon.',
      },
      {
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        medicationId: medAmlodipine.id,
        medicineName: 'Amlodipine Besylate',
        dosage: '5 mg',
        currentStock: 24,
        unit: 'tablets',
        lowStockThreshold: 8,
        expiryDate: '2027-09-15',
        pharmacyName: 'MedPlus Pharmacy',
        externalPharmacyUrl: 'https://www.pharmeasy.in/search/all?name=Amlodipine%205',
        notes: 'Sufficient for 3 weeks.',
      },
      {
        familyId: sharmaFamily.id,
        patientId: sunitaPatient.id,
        medicationId: medThyroxine.id,
        medicineName: 'Levothyroxine Sodium',
        dosage: '50 mcg',
        currentStock: 0,
        unit: 'tablets',
        lowStockThreshold: 10,
        expiryDate: '2027-03-01',
        pharmacyName: 'PharmEasy Reference',
        externalPharmacyUrl: 'https://www.pharmeasy.in/search/all?name=Thyronorm%2050',
        notes: 'Out of stock — purchase new bottle urgently.',
      },
    ],
  });

  // 11. Conversations & Messages
  const convo = await prisma.conversation.create({
    data: {
      familyId: sharmaFamily.id,
      patientId: rameshPatient.id,
      subject: 'Ramesh Sharma — Evening Medication & Glucose Monitoring',
      createdByUserId: familyPriya.id,
      participants: {
        create: [{ userId: familyPriya.id }, { userId: nurseAnita.id }],
      },
      messages: {
        create: [
          {
            senderUserId: nurseAnita.id,
            body: 'Good morning Priya. Ramesh ji had mild nausea last evening so we held the 8:30 PM Metformin dose and informed you by phone.',
          },
          {
            senderUserId: familyPriya.id,
            body: 'Thank you Anita! I spoke with Dr. Murthy and he advised continuing the morning dose as scheduled and checking fasting sugar today.',
          },
        ],
      },
    },
  });

  // 12. Notifications & Activity Logs
  await prisma.notification.createMany({
    data: [
      {
        userId: nurseAnita.id,
        type: 'MEDICATION_DUE',
        title: 'Morning Doses Due Today',
        message: 'Ramesh Sharma and Sunita Sharma have scheduled morning medications today.',
        relatedEntityType: 'MedicationSchedule',
      },
      {
        userId: nurseAnita.id,
        type: 'MESSAGE',
        title: 'New Message from Priya Sharma',
        message: 'Reply in "Ramesh Sharma — Evening Medication & Glucose Monitoring".',
        relatedEntityType: 'Conversation',
        relatedEntityId: convo.id,
      },
      {
        userId: familyPriya.id,
        type: 'INVENTORY',
        title: 'Medicine Stock Alert',
        message: 'Levothyroxine Sodium is out of stock (0 tablets) and Metformin is low (6 tablets).',
        relatedEntityType: 'MedicineInventory',
      },
      {
        userId: familyPriya.id,
        type: 'MEDICATION_RECORDED',
        title: 'Medication Dose Not Given',
        message: 'Anita Deshmukh recorded Metformin 500mg as Not Given yesterday evening (Needs Review).',
        relatedEntityType: 'MedicationRecord',
        relatedEntityId: rec2.id,
      },
      {
        userId: patientRameshUser.id,
        type: 'APPOINTMENT',
        title: 'Upcoming Appointment Tomorrow',
        message: 'Dr. K. S. Murthy at Apollo Medical Centre tomorrow at 11:00 AM.',
        relatedEntityType: 'Appointment',
      },
    ],
  });

  await prisma.activityLog.createMany({
    data: [
      {
        userId: familyPriya.id,
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        actionType: 'NURSE_ASSIGNED',
        entityType: 'NurseAssignment',
        summary: 'Priya Sharma assigned Nurse Anita Deshmukh to Sharma Family Circle.',
      },
      {
        userId: nurseAnita.id,
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        actionType: 'MEDICATION_GIVEN',
        entityType: 'MedicationRecord',
        entityId: rec1.id,
        summary: 'Anita Deshmukh recorded Metformin Hydrochloride (500 mg) as Given for Ramesh Sharma.',
      },
      {
        userId: nurseAnita.id,
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        actionType: 'MEDICATION_NOT_GIVEN',
        entityType: 'MedicationRecord',
        entityId: rec2.id,
        summary: 'Anita Deshmukh recorded Metformin Hydrochloride (500 mg) as Not Given for Ramesh Sharma.',
      },
      {
        userId: familyPriya.id,
        familyId: sharmaFamily.id,
        patientId: rameshPatient.id,
        actionType: 'COMPLAINT_SUBMITTED',
        entityType: 'Complaint',
        summary: 'Priya Sharma submitted scheduling feedback: Evening dose delayed by 40 minutes on Tuesday.',
      },
    ],
  });

  return {
    users: { nurseAnita, nurseVikram, familyPriya, familyMeera, patientRameshUser, patientLakshmiUser },
    families: { sharmaFamily, nairFamily },
    patients: { rameshPatient, sunitaPatient, lakshmiPatient },
  };
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seedDatabase()
    .then(() => {
      console.log('Parivaar Saathi database seeded with synthetic academic demo data.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
