import prisma from '../db/prisma.js';
import { ForbiddenError, NotFoundError } from '../utils/errors.js';

export async function getAuthorizedFamilyIds(user) {
  if (!user) return [];

  if (user.role === 'FAMILY_MEMBER') {
    const ids = new Set();
    if (user.familyProfile?.id) {
      ids.add(user.familyProfile.id);
    } else {
      const fam = await prisma.familyProfile.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });
      if (fam) ids.add(fam.id);
    }

    const memberships = await prisma.familyMembership.findMany({
      where: { userId: user.id, isActive: true },
      select: { familyId: true },
    });
    for (const m of memberships) ids.add(m.familyId);
    return [...ids];
  }

  if (user.role === 'NURSE') {
    const nurseProfile =
      user.nurseProfile ||
      (await prisma.nurseProfile.findUnique({ where: { userId: user.id } }));
    if (!nurseProfile) return [];
    const assignments = await prisma.nurseAssignment.findMany({
      where: { nurseId: nurseProfile.id, status: 'ACTIVE' },
      select: { familyId: true },
    });
    return assignments.map((a) => a.familyId);
  }

  if (user.role === 'PATIENT') {
    const patientProfile =
      user.patientProfile ||
      (await prisma.patientProfile.findUnique({ where: { userId: user.id } }));
    if (!patientProfile) return [];
    const links = await prisma.familyPatient.findMany({
      where: { patientId: patientProfile.id, isActive: true },
      select: { familyId: true },
    });
    return links.map((l) => l.familyId);
  }

  return [];
}

export async function getAuthorizedPatientIds(user) {
  if (!user) return [];

  if (user.role === 'PATIENT') {
    const patientProfile =
      user.patientProfile ||
      (await prisma.patientProfile.findUnique({ where: { userId: user.id } }));
    return patientProfile ? [patientProfile.id] : [];
  }

  const familyIds = await getAuthorizedFamilyIds(user);
  if (familyIds.length === 0) return [];

  const links = await prisma.familyPatient.findMany({
    where: { familyId: { in: familyIds }, isActive: true },
    select: { patientId: true },
  });
  return [...new Set(links.map((l) => l.patientId))];
}

export async function assertCanAccessFamily(user, familyId) {
  const family = await prisma.familyProfile.findUnique({
    where: { id: familyId },
  });
  if (!family) {
    throw new NotFoundError('Family not found');
  }
  const allowedFamilyIds = await getAuthorizedFamilyIds(user);
  if (!allowedFamilyIds.includes(familyId)) {
    throw new ForbiddenError('You are not authorized to access this family.');
  }
  return family;
}

export async function assertCanAccessPatient(user, patientId) {
  const patient = await prisma.patientProfile.findUnique({
    where: { id: patientId },
    include: {
      familyLinks: {
        where: { isActive: true },
      },
    },
  });
  if (!patient) {
    throw new NotFoundError('Patient not found');
  }

  if (user.role === 'PATIENT') {
    if (patient.userId !== user.id) {
      throw new ForbiddenError('Patients can only access their own healthcare records.');
    }
    return patient;
  }

  const allowedFamilyIds = await getAuthorizedFamilyIds(user);
  const sharesAuthorizedFamily = patient.familyLinks.some((link) =>
    allowedFamilyIds.includes(link.familyId)
  );
  if (!sharesAuthorizedFamily) {
    throw new ForbiddenError('You are not authorized to access this patient.');
  }
  return patient;
}

export async function getFamilyCareTeamUserIds(familyId, patientId = null) {
  const userIds = new Set();

  const family = await prisma.familyProfile.findUnique({
    where: { id: familyId },
    select: { userId: true },
  });
  if (family?.userId) userIds.add(family.userId);

  const coMembers = await prisma.familyMembership.findMany({
    where: { familyId, isActive: true },
    select: { userId: true },
  });
  for (const m of coMembers) userIds.add(m.userId);

  const activeAssignments = await prisma.nurseAssignment.findMany({
    where: { familyId, status: 'ACTIVE' },
    include: { nurse: { select: { userId: true } } },
  });
  for (const assignment of activeAssignments) {
    if (assignment.nurse?.userId) userIds.add(assignment.nurse.userId);
  }

  if (patientId) {
    const patient = await prisma.patientProfile.findUnique({
      where: { id: patientId },
      select: { userId: true },
    });
    if (patient?.userId) userIds.add(patient.userId);
  }

  return [...userIds];
}
