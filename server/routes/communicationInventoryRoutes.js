import express from 'express';
import { z } from 'zod';
import prisma from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  assertCanAccessFamily,
  assertCanAccessPatient,
  getAuthorizedFamilyIds,
  getAuthorizedPatientIds,
  getFamilyCareTeamUserIds,
} from '../services/authorizationService.js';
import { createNotifications, emitCareSyncForFamily, logActivity } from '../services/activityService.js';
import { computePatientAdherence } from '../services/adherenceService.js';
import { resolveValidTimeZone } from '../utils/dates.js';
import { ForbiddenError, NotFoundError, ValidationError, asyncHandler } from '../utils/errors.js';

const router = express.Router();

// ==================== CONVERSATIONS & MESSAGES ====================

async function assertCanAccessConversation(user, conversationId) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: { select: { userId: true } },
    },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation not found.');
  }
  await assertCanAccessFamily(user, conversation.familyId);

  const isParticipant = conversation.participants.some((p) => p.userId === user.id);
  if (user.role === 'PATIENT' && !isParticipant) {
    throw new ForbiddenError('You do not have access to this conversation.');
  }
  if (!isParticipant && user.role !== 'FAMILY_MEMBER') {
    throw new ForbiddenError('You are not a participant in this conversation.');
  }
  return conversation;
}

// GET /api/conversations
router.get(
  '/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const familyIds = await getAuthorizedFamilyIds(req.user);
    if (familyIds.length === 0) {
      return res.json({ success: true, data: { conversations: [] } });
    }

    const conversations = await prisma.conversation.findMany({
      where: {
        familyId: { in: familyIds },
        participants: {
          some: { userId: req.user.id },
        },
      },
      include: {
        family: { select: { id: true, familyName: true } },
        patient: { select: { id: true, fullName: true } },
        participants: {
          include: {
            user: { select: { id: true, name: true, role: true, email: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { sender: { select: { id: true, name: true, role: true } } },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.json({ success: true, data: { conversations } });
  })
);

// POST /api/conversations
router.post(
  '/conversations',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      familyId: z.string().optional(),
      patientId: z.string().optional().nullable(),
      subject: z.string().trim().min(2, 'Subject is required').max(150),
      initialMessage: z.string().trim().min(1, 'Initial message is required').max(2000),
      participantUserIds: z.array(z.string()).optional(),
    });
    const parsed = schema.parse(req.body);

    const familyIds = await getAuthorizedFamilyIds(req.user);
    const familyId = parsed.familyId || familyIds[0];
    if (!familyId) throw new ValidationError('Family ID is required.');
    await assertCanAccessFamily(req.user, familyId);
    if (parsed.patientId) await assertCanAccessPatient(req.user, parsed.patientId);

    const careTeamIds = await getFamilyCareTeamUserIds(familyId, null);
    const participantIds = [
      ...new Set([
        req.user.id,
        ...(parsed.participantUserIds?.length
          ? parsed.participantUserIds.filter((id) => careTeamIds.includes(id))
          : careTeamIds),
      ]),
    ];

    const conversation = await prisma.$transaction(async (tx) => {
      const created = await tx.conversation.create({
        data: {
          familyId,
          patientId: parsed.patientId || null,
          subject: parsed.subject,
          createdByUserId: req.user.id,
          participants: {
            create: participantIds.map((userId) => ({ userId })),
          },
          messages: {
            create: {
              senderUserId: req.user.id,
              body: parsed.initialMessage,
            },
          },
        },
        include: {
          family: { select: { id: true, familyName: true } },
          patient: { select: { id: true, fullName: true } },
          participants: {
            include: { user: { select: { id: true, name: true, role: true } } },
          },
          messages: {
            include: { sender: { select: { id: true, name: true, role: true } } },
          },
        },
      });

      const recipients = participantIds.filter((id) => id !== req.user.id);
      await createNotifications(
        recipients,
        {
          type: 'MESSAGE',
          title: 'New Care Conversation',
          message: `${req.user.name} started "${created.subject}".`,
          relatedEntityType: 'Conversation',
          relatedEntityId: created.id,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { conversation } });
  })
);

// GET /api/messages?conversationId=...
router.get(
  '/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = String(req.query.conversationId || '');
    if (!conversationId) {
      throw new ValidationError('conversationId query parameter is required.');
    }
    await assertCanAccessConversation(req.user, conversationId);

    const messages = await prisma.message.findMany({
      where: { conversationId },
      include: {
        sender: { select: { id: true, name: true, role: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    res.json({ success: true, data: { messages } });
  })
);

// POST /api/messages
router.post(
  '/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      conversationId: z.string().min(1, 'Conversation ID is required'),
      body: z.string().trim().min(1, 'Message text is required').max(2000),
    });
    const parsed = schema.parse(req.body);
    const conversation = await assertCanAccessConversation(req.user, parsed.conversationId);

    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderUserId: req.user.id,
          body: parsed.body,
        },
        include: {
          sender: { select: { id: true, name: true, role: true } },
        },
      });

      await tx.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
      });

      const recipients = conversation.participants
        .map((p) => p.userId)
        .filter((id) => id !== req.user.id);

      await createNotifications(
        recipients,
        {
          type: 'MESSAGE',
          title: `New Reply: ${conversation.subject}`,
          message: `${req.user.name}: ${parsed.body.slice(0, 80)}`,
          relatedEntityType: 'Conversation',
          relatedEntityId: conversation.id,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ success: true, data: { message } });
  })
);

// GET /api/reports — Healthcare summary reports for authorized patients (complete DB adherence, N/A if zero doses)
router.get(
  '/reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const period = req.query.period ? String(req.query.period) : '30d';
    const patientIds = await getAuthorizedPatientIds(req.user);
    if (patientIds.length === 0) {
      return res.json({ success: true, data: { reports: [] } });
    }

    const patients = await prisma.patientProfile.findMany({
      where: { id: { in: patientIds }, isActive: true },
      include: {
        familyLinks: {
          where: { isActive: true },
          include: { family: { select: { careTimezone: true } } },
        },
        medications: { where: { isActive: true } },
        appointments: { orderBy: { appointmentDate: 'desc' }, take: 20 },
        careTasks: { orderBy: { scheduledDate: 'desc' }, take: 50 },
        vitals: { orderBy: { recordedAt: 'desc' }, take: 20 },
      },
    });

    const reports = await Promise.all(
      patients.map(async (p) => {
        const tz = resolveValidTimeZone(
          req.user?.preferences?.timezone || p.familyLinks?.[0]?.family?.careTimezone
        );
        const adherence = await computePatientAdherence(p.id, { period, timeZone: tz });
        const completedTasks = p.careTasks.filter((t) => t.status === 'COMPLETED').length;

        return {
          patientId: p.id,
          patientName: p.fullName,
          bloodGroup: p.bloodGroup,
          careTimezone: tz,
          conditions: JSON.parse(p.medicalConditions || '[]'),
          allergies: JSON.parse(p.allergies || '[]'),
          activeMedicationsCount: p.medications.length,
          reportingPeriod: adherence.period,
          periodKey: adherence.periodKey,
          periodStartDate: adherence.periodStartDate,
          periodEndDate: adherence.periodEndDate,
          totalDoseRecords: adherence.denominator,
          givenDosesCount: adherence.breakdown.givenCount,
          notGivenDosesCount: adherence.breakdown.notGivenCount,
          missedDosesCount: adherence.breakdown.unresolvedOverdueCount,
          pendingUpcomingCount: adherence.breakdown.pendingUpcomingCount,
          cancelledDosesCount: adherence.breakdown.cancelledCount,
          adherenceNumerator: adherence.numerator,
          adherenceDenominator: adherence.denominator,
          adherenceRate: adherence.adherenceRate,
          adherenceDisplay: adherence.adherenceDisplay,
          completedCareTasksCount: completedTasks,
          totalCareTasksCount: p.careTasks.length,
          upcomingAppointmentsCount: p.appointments.filter((a) =>
            ['SCHEDULED', 'RESCHEDULED'].includes(a.status)
          ).length,
          recentVitalsCount: p.vitals.length,
          generatedAt: new Date().toISOString(),
        };
      })
    );

    res.json({ success: true, data: { reports } });
  })
);

// ==================== MEDICINE INVENTORY ====================

function enrichInventoryItem(item) {
  let stockStatus = 'IN_STOCK';
  if (item.currentStock <= 0) stockStatus = 'OUT_OF_STOCK';
  else if (item.currentStock <= item.lowStockThreshold) stockStatus = 'LOW_STOCK';
  return { ...item, stockStatus };
}

// GET /api/inventory
router.get(
  '/inventory',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const familyIds = await getAuthorizedFamilyIds(req.user);
    if (familyIds.length === 0) {
      return res.json({ success: true, data: { items: [] } });
    }

    const items = await prisma.medicineInventory.findMany({
      where: {
        familyId: { in: familyIds },
        ...(req.query.familyId ? { familyId: String(req.query.familyId) } : {}),
        ...(req.query.patientId ? { patientId: String(req.query.patientId) } : {}),
      },
      include: {
        patient: { select: { id: true, fullName: true } },
        medication: { select: { id: true, name: true, dosage: true } },
        linkedMedications: { select: { id: true, name: true, dosage: true, inventoryQuantityPerDose: true } },
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { actor: { select: { id: true, name: true, role: true } } },
        },
      },
      orderBy: [{ currentStock: 'asc' }, { medicineName: 'asc' }],
    });

    res.json({
      success: true,
      data: {
        items: items.map(enrichInventoryItem),
      },
    });
  })
);

// POST /api/inventory
router.post(
  '/inventory',
  requireAuth,
  requireRole('FAMILY_MEMBER'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      familyId: z.string().optional(),
      patientId: z.string().optional().nullable(),
      medicationId: z.string().optional().nullable(),
      medicineName: z.string().trim().min(2).max(120),
      dosage: z.string().trim().max(60).optional().or(z.literal('')),
      currentStock: z.number().int().min(0),
      unit: z.string().trim().max(30).default('tablets'),
      lowStockThreshold: z.number().int().min(1).default(10),
      expiryDate: z.string().trim().max(30).optional().or(z.literal('')),
      pharmacyName: z.string().trim().max(120).optional().or(z.literal('')),
      externalPharmacyUrl: z.string().trim().max(300).optional().or(z.literal('')),
      notes: z.string().trim().max(400).optional().or(z.literal('')),
    });
    const parsed = schema.parse(req.body);

    const familyId = parsed.familyId || req.user.familyProfile?.id;
    if (!familyId) throw new ValidationError('Family ID is required.');
    await assertCanAccessFamily(req.user, familyId);
    if (parsed.patientId) await assertCanAccessPatient(req.user, parsed.patientId);

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.medicineInventory.create({
        data: {
          familyId,
          patientId: parsed.patientId || null,
          medicationId: parsed.medicationId || null,
          medicineName: parsed.medicineName,
          dosage: parsed.dosage || null,
          currentStock: parsed.currentStock,
          unit: parsed.unit,
          lowStockThreshold: parsed.lowStockThreshold,
          expiryDate: parsed.expiryDate || null,
          pharmacyName: parsed.pharmacyName || null,
          externalPharmacyUrl: parsed.externalPharmacyUrl || null,
          lastRestockedAt: new Date(),
          notes: parsed.notes || null,
        },
        include: {
          patient: { select: { id: true, fullName: true } },
        },
      });

      await tx.inventoryTransaction.create({
        data: {
          inventoryId: created.id,
          familyId,
          actorUserId: req.user.id,
          type: 'INITIAL',
          quantityDelta: created.currentStock,
          previousStock: 0,
          newStock: created.currentStock,
          reason: `Initial stock recorded for ${created.medicineName}.`,
        },
      });

      if (parsed.medicationId) {
        await tx.medication.updateMany({
          where: { id: parsed.medicationId, familyId },
          data: { inventoryItemId: created.id },
        });
      }

      await logActivity(
        {
          userId: req.user.id,
          familyId,
          patientId: parsed.patientId || null,
          actionType: 'INVENTORY_ADDED',
          entityType: 'MedicineInventory',
          entityId: created.id,
          summary: `Added ${created.medicineName} (${created.currentStock} ${created.unit}) to medicine inventory.`,
        },
        tx
      );

      return created;
    });

    await emitCareSyncForFamily({
      familyId,
      patientId: parsed.patientId || null,
      actorUserId: req.user.id,
      domain: 'inventory',
      action: 'created',
      entityId: item.id,
    });

    res.status(201).json({ success: true, data: { item: enrichInventoryItem(item) } });
  })
);

// PATCH /api/inventory/:id
router.patch(
  '/inventory/:id',
  requireAuth,
  requireRole('FAMILY_MEMBER', 'NURSE'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.medicineInventory.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new NotFoundError('Inventory item not found.');
    await assertCanAccessFamily(req.user, existing.familyId);

    const schema = z.object({
      currentStock: z.number().int().min(0).optional(),
      lowStockThreshold: z.number().int().min(1).optional(),
      expiryDate: z.string().trim().max(30).optional().nullable(),
      pharmacyName: z.string().trim().max(120).optional().nullable(),
      externalPharmacyUrl: z.string().trim().max(300).optional().nullable(),
      notes: z.string().trim().max(400).optional().nullable(),
    });
    const parsed = schema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const restocked =
        parsed.currentStock !== undefined && parsed.currentStock > existing.currentStock;
      const item = await tx.medicineInventory.update({
        where: { id: existing.id },
        data: {
          ...parsed,
          ...(restocked ? { lastRestockedAt: new Date() } : {}),
        },
        include: {
          patient: { select: { id: true, fullName: true } },
        },
      });

      if (
        parsed.currentStock !== undefined &&
        parsed.currentStock !== existing.currentStock
      ) {
        const delta = parsed.currentStock - existing.currentStock;
        await tx.inventoryTransaction.create({
          data: {
            inventoryId: item.id,
            familyId: existing.familyId,
            actorUserId: req.user.id,
            type: delta > 0 ? 'RESTOCK' : 'ADJUSTMENT',
            quantityDelta: delta,
            previousStock: existing.currentStock,
            newStock: parsed.currentStock,
            reason:
              delta > 0
                ? `Manual restock (+${delta} ${item.unit}).`
                : `Manual stock adjustment (${delta} ${item.unit}).`,
          },
        });
      }

      if (
        parsed.currentStock !== undefined &&
        parsed.currentStock <= item.lowStockThreshold &&
        existing.currentStock > existing.lowStockThreshold
      ) {
        const teamIds = await getFamilyCareTeamUserIds(existing.familyId, null);
        await createNotifications(
          teamIds,
          {
            type: 'INVENTORY',
            title: parsed.currentStock === 0 ? 'Medicine Out of Stock' : 'Low Medicine Stock Alert',
            message: `${item.medicineName} has ${item.currentStock} ${item.unit} remaining.`,
            relatedEntityType: 'MedicineInventory',
            relatedEntityId: item.id,
          },
          tx
        );
      }

      return item;
    });

    res.json({ success: true, data: { item: enrichInventoryItem(updated) } });
  })
);

export default router;
