import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export async function clearDatabase() {
  await prisma.message.deleteMany();
  await prisma.conversationParticipant.deleteMany();
  await prisma.conversation.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.recordAudit.deleteMany();
  await prisma.recordAttachment.deleteMany();
  await prisma.medicationRecord.deleteMany();
  await prisma.medicationSchedule.deleteMany();
  await prisma.medicineInventory.deleteMany();
  await prisma.medication.deleteMany();
  await prisma.careTask.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.complaint.deleteMany();
  await prisma.reminder.deleteMany();
  await prisma.nurseAssignment.deleteMany();
  await prisma.familyPatient.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.session.deleteMany();
  await prisma.patientProfile.deleteMany();
  await prisma.nurseProfile.deleteMany();
  await prisma.familyProfile.deleteMany();
  await prisma.user.deleteMany();

  const uploadDir = path.resolve(process.cwd(), 'server/uploads');
  if (fs.existsSync(uploadDir)) {
    for (const file of fs.readdirSync(uploadDir)) {
      if (file !== '.gitkeep') {
        fs.unlinkSync(path.join(uploadDir, file));
      }
    }
  }
}

if (process.argv[1] && process.argv[1].endsWith('clear.js')) {
  clearDatabase()
    .then(() => {
      console.log('Parivaar Saathi database and uploads cleared cleanly.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Clear failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
