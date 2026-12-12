import prisma from '../db/prisma.js';
import { getFamilyCareTeamUserIds } from './authorizationService.js';

export async function logActivity(
  { userId, familyId = null, patientId = null, actionType, entityType, entityId = null, summary, metadata = null },
  db = prisma
) {
  return db.activityLog.create({
    data: {
      userId,
      familyId,
      patientId,
      actionType,
      entityType,
      entityId,
      summary,
      metadataJson: metadata ? JSON.stringify(metadata) : null,
    },
  });
}

export async function createNotifications(
  userIds,
  { type, title, message, relatedEntityType = null, relatedEntityId = null },
  db = prisma
) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  return Promise.all(
    uniqueIds.map((userId) =>
      db.notification.create({
        data: {
          userId,
          type,
          title,
          message,
          relatedEntityType,
          relatedEntityId,
        },
      })
    )
  );
}

export async function notifyFamilyCareTeam(
  { familyId, patientId = null, excludeUserId = null, type, title, message, relatedEntityType = null, relatedEntityId = null },
  db = prisma
) {
  const teamUserIds = await getFamilyCareTeamUserIds(familyId, patientId);
  const recipients = excludeUserId
    ? teamUserIds.filter((id) => id !== excludeUserId)
    : teamUserIds;

  return createNotifications(
    recipients,
    { type, title, message, relatedEntityType, relatedEntityId },
    db
  );
}
