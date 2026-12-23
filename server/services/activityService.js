import prisma from '../db/prisma.js';
import { getFamilyCareTeamUserIds } from './authorizationService.js';
import { careEventBus } from './eventBus.js';

export async function logActivity(
  {
    userId,
    familyId = null,
    patientId = null,
    actionType,
    entityType,
    entityId = null,
    summary,
    metadata = null,
  },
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
  {
    type,
    title,
    message,
    relatedEntityType = null,
    relatedEntityId = null,
    familyId = null,
    patientId = null,
    actorUserId = null,
    domain = null,
    action = 'updated',
  },
  db = prisma
) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const created = await Promise.all(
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

  // Emit live real-time SSE event to authorized recipients (and sync actor's dashboard cleanly)
  const syncRecipients = actorUserId
    ? [...new Set([...uniqueIds, actorUserId])]
    : uniqueIds;

  careEventBus.emitToUsers(syncRecipients, {
    type,
    domain: domain || (relatedEntityType || 'general').toLowerCase(),
    action,
    entityId: relatedEntityId,
    familyId,
    patientId,
    actorUserId,
    title,
    message,
    toastType:
      type === 'INVENTORY' || type === 'MEDICATION_OVERDUE' || type === 'MEDICATION_ESCALATION'
        ? 'warning'
        : 'info',
  });

  return created;
}

export async function notifyFamilyCareTeam(
  {
    familyId,
    patientId = null,
    excludeUserId = null,
    type,
    title,
    message,
    relatedEntityType = null,
    relatedEntityId = null,
    domain = null,
    action = 'updated',
  },
  db = prisma
) {
  const teamUserIds = await getFamilyCareTeamUserIds(familyId, patientId);
  const recipients = excludeUserId
    ? teamUserIds.filter((id) => id !== excludeUserId)
    : teamUserIds;

  const created = await createNotifications(
    recipients,
    {
      type,
      title,
      message,
      relatedEntityType,
      relatedEntityId,
      familyId,
      patientId,
      actorUserId: excludeUserId,
      domain,
      action,
    },
    db
  );

  // If recipients was empty (e.g. solo family member performing an action), still sync actor's views
  if (recipients.length === 0 && excludeUserId) {
    careEventBus.emitToUsers([excludeUserId], {
      type: `${type}_SYNC`,
      domain: domain || (relatedEntityType || 'general').toLowerCase(),
      action,
      entityId: relatedEntityId,
      familyId,
      patientId,
      actorUserId: excludeUserId,
    });
  }

  return created;
}

export async function emitCareSyncForFamily(
  { familyId, patientId = null, actorUserId = null, domain, action, entityId = null }
) {
  const teamUserIds = await getFamilyCareTeamUserIds(familyId, patientId);
  careEventBus.emitToUsers(teamUserIds, {
    type: 'CARE_SYNC',
    domain,
    action,
    entityId,
    familyId,
    patientId,
    actorUserId,
  });
}
