import { notifyFamilyCareTeam } from './activityService.js';

/**
 * Resolves explicit inventory linkage for a Medication.
 * Uses Medication.inventoryItemId first; if absent, falls back ONLY to an explicit
 * MedicineInventory.medicationId foreign key (never guesses from unrestricted text).
 */
export async function resolveLinkedInventory(tx, medication) {
  if (medication.inventoryItemId) {
    return tx.medicineInventory.findFirst({
      where: { id: medication.inventoryItemId, familyId: medication.familyId },
    });
  }
  return tx.medicineInventory.findFirst({
    where: { medicationId: medication.id, familyId: medication.familyId },
  });
}

async function emitStockAlertIfNeeded(tx, { item, previousStock, nextStock, patientId }) {
  if (nextStock <= item.lowStockThreshold && previousStock > item.lowStockThreshold) {
    await notifyFamilyCareTeam(
      {
        familyId: item.familyId,
        patientId: patientId || item.patientId || null,
        type: 'INVENTORY',
        title: nextStock === 0 ? 'Medicine Out of Stock' : 'Low Medicine Stock Alert',
        message: `${item.medicineName} dropped to ${nextStock} ${item.unit} after administration.`,
        relatedEntityType: 'MedicineInventory',
        relatedEntityId: item.id,
      },
      tx
    );
  }
}

/**
 * Deducts explicit inventory units on GIVEN administration inside a DB transaction.
 * Guarded against duplicate deductions for the same MedicationRecord.
 */
export async function deductInventoryForRecord(
  tx,
  { medication, record, actorUserId, patientId }
) {
  const existingDeduction = await tx.inventoryTransaction.findFirst({
    where: {
      medicationRecordId: record.id,
      type: 'DEDUCTION',
    },
  });
  if (existingDeduction) return null;

  const item = await resolveLinkedInventory(tx, medication);
  if (!item || item.currentStock <= 0) return null;

  const units = Math.max(1, Number(medication.inventoryQuantityPerDose || 1));
  const actualDeducted = Math.min(item.currentStock, units);
  if (actualDeducted <= 0) return null;

  const nextStock = item.currentStock - actualDeducted;
  const updated = await tx.medicineInventory.update({
    where: { id: item.id },
    data: { currentStock: nextStock },
  });

  await tx.inventoryTransaction.create({
    data: {
      inventoryId: item.id,
      familyId: item.familyId,
      medicationRecordId: record.id,
      actorUserId,
      type: 'DEDUCTION',
      quantityDelta: -actualDeducted,
      previousStock: item.currentStock,
      newStock: nextStock,
      reason: `Deducted ${actualDeducted} ${item.unit} for Given dose of ${medication.name}.`,
    },
  });

  await emitStockAlertIfNeeded(tx, {
    item: updated,
    previousStock: item.currentStock,
    nextStock,
    patientId,
  });

  return updated;
}

/**
 * Reconciles linked inventory when an immutable audit correction changes the effective outcome:
 * - GIVEN -> NOT_GIVEN: reverses any net deduction made for that record.
 * - NOT_GIVEN -> GIVEN: performs deduction if not currently deducted.
 */
export async function reconcileInventoryForCorrection(
  tx,
  { medication, record, previousEffectiveStatus, nextEffectiveStatus, actorUserId }
) {
  if (!previousEffectiveStatus || previousEffectiveStatus === nextEffectiveStatus) {
    return null;
  }

  const item = await resolveLinkedInventory(tx, medication);
  if (!item) return null;

  const txs = await tx.inventoryTransaction.findMany({
    where: { medicationRecordId: record.id },
  });
  const netDeltaForRecord = txs.reduce((sum, t) => sum + t.quantityDelta, 0);

  if (previousEffectiveStatus === 'GIVEN' && nextEffectiveStatus === 'NOT_GIVEN') {
    if (netDeltaForRecord >= 0) return null; // nothing net deducted
    const restoreUnits = Math.abs(netDeltaForRecord);
    const nextStock = item.currentStock + restoreUnits;
    const updated = await tx.medicineInventory.update({
      where: { id: item.id },
      data: { currentStock: nextStock },
    });
    await tx.inventoryTransaction.create({
      data: {
        inventoryId: item.id,
        familyId: item.familyId,
        medicationRecordId: record.id,
        actorUserId,
        type: 'REVERSAL',
        quantityDelta: restoreUnits,
        previousStock: item.currentStock,
        newStock: nextStock,
        reason: `Reversed deduction after audit correction changed status to NOT_GIVEN.`,
      },
    });
    return updated;
  }

  if (previousEffectiveStatus === 'NOT_GIVEN' && nextEffectiveStatus === 'GIVEN') {
    if (netDeltaForRecord < 0) return null; // already deducted
    const units = Math.max(1, Number(medication.inventoryQuantityPerDose || 1));
    const actualDeducted = Math.min(item.currentStock, units);
    if (actualDeducted <= 0) return null;
    const nextStock = item.currentStock - actualDeducted;
    const updated = await tx.medicineInventory.update({
      where: { id: item.id },
      data: { currentStock: nextStock },
    });
    await tx.inventoryTransaction.create({
      data: {
        inventoryId: item.id,
        familyId: item.familyId,
        medicationRecordId: record.id,
        actorUserId,
        type: 'DEDUCTION',
        quantityDelta: -actualDeducted,
        previousStock: item.currentStock,
        newStock: nextStock,
        reason: `Applied deduction after audit correction changed status to GIVEN.`,
      },
    });
    await emitStockAlertIfNeeded(tx, {
      item: updated,
      previousStock: item.currentStock,
      nextStock,
      patientId: record.patientId,
    });
    return updated;
  }

  return null;
}
