-- CreateTable
CREATE TABLE "MedicationAudit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "medicationId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actionType" TEXT NOT NULL,
    "previousSnapshot" TEXT,
    "newSnapshot" TEXT,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicationAudit_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationAudit_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MedicationReminderState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scheduleId" TEXT NOT NULL,
    "dueNotifiedAt" DATETIME,
    "lastOverdueNotifiedAt" DATETIME,
    "overdueAlertCount" INTEGER NOT NULL DEFAULT 0,
    "escalatedAt" DATETIME,
    "acknowledgedAt" DATETIME,
    "acknowledgedByUserId" TEXT,
    "resolvedAt" DATETIME,
    "resolutionReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MedicationReminderState_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "MedicationSchedule" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationReminderState_acknowledgedByUserId_fkey" FOREIGN KEY ("acknowledgedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InventoryTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inventoryId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "medicationRecordId" TEXT,
    "actorUserId" TEXT,
    "type" TEXT NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "previousStock" INTEGER NOT NULL,
    "newStock" INTEGER NOT NULL,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryTransaction_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "MedicineInventory" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryTransaction_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "FamilyProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InventoryTransaction_medicationRecordId_fkey" FOREIGN KEY ("medicationRecordId") REFERENCES "MedicationRecord" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "InventoryTransaction_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_FamilyProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "familyName" TEXT NOT NULL,
    "familyCode" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "careTimezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "emergencyNotes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "FamilyProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_FamilyProfile" ("address", "city", "createdAt", "emergencyNotes", "familyCode", "familyName", "id", "updatedAt", "userId") SELECT "address", "city", "createdAt", "emergencyNotes", "familyCode", "familyName", "id", "updatedAt", "userId" FROM "FamilyProfile";
DROP TABLE "FamilyProfile";
ALTER TABLE "new_FamilyProfile" RENAME TO "FamilyProfile";
CREATE UNIQUE INDEX "FamilyProfile_userId_key" ON "FamilyProfile"("userId");
CREATE UNIQUE INDEX "FamilyProfile_familyCode_key" ON "FamilyProfile"("familyCode");
CREATE TABLE "new_Medication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "patientId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dosage" TEXT NOT NULL,
    "form" TEXT NOT NULL DEFAULT 'Tablet',
    "frequency" TEXT NOT NULL,
    "scheduledTimes" TEXT NOT NULL DEFAULT '[]',
    "timingInstruction" TEXT,
    "prescribedBy" TEXT,
    "prescriptionRef" TEXT,
    "startDate" TEXT,
    "endDate" TEXT,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "scheduleHorizonDays" INTEGER NOT NULL DEFAULT 14,
    "inventoryItemId" TEXT,
    "inventoryQuantityPerDose" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "discontinuedAt" DATETIME,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Medication_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Medication_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "FamilyProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Medication_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Medication_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "MedicineInventory" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Medication" ("createdAt", "createdByUserId", "dosage", "endDate", "familyId", "form", "frequency", "id", "isActive", "name", "notes", "patientId", "prescribedBy", "prescriptionRef", "scheduledTimes", "startDate", "timingInstruction", "updatedAt") SELECT "createdAt", "createdByUserId", "dosage", "endDate", "familyId", "form", "frequency", "id", "isActive", "name", "notes", "patientId", "prescribedBy", "prescriptionRef", "scheduledTimes", "startDate", "timingInstruction", "updatedAt" FROM "Medication";
DROP TABLE "Medication";
ALTER TABLE "new_Medication" RENAME TO "Medication";
CREATE INDEX "Medication_patientId_isActive_idx" ON "Medication"("patientId", "isActive");
CREATE INDEX "Medication_familyId_idx" ON "Medication"("familyId");
CREATE TABLE "new_MedicationRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scheduleId" TEXT,
    "clientRequestId" TEXT,
    "medicationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "nurseUserId" TEXT NOT NULL,
    "scheduledAt" DATETIME NOT NULL,
    "careTimezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "recordedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "administrationStatus" TEXT NOT NULL,
    "reasonIfNotGiven" TEXT,
    "notes" TEXT,
    "effectiveStatus" TEXT,
    "effectiveReason" TEXT,
    "effectiveNotes" TEXT,
    "cameraExceptionReason" TEXT,
    "proofStatus" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicationRecord_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "MedicationSchedule" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "MedicationRecord_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationRecord_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationRecord_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "FamilyProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationRecord_nurseUserId_fkey" FOREIGN KEY ("nurseUserId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_MedicationRecord" ("administrationStatus", "createdAt", "familyId", "id", "medicationId", "notes", "nurseUserId", "patientId", "proofStatus", "reasonIfNotGiven", "recordedAt", "scheduleId", "scheduledAt") SELECT "administrationStatus", "createdAt", "familyId", "id", "medicationId", "notes", "nurseUserId", "patientId", "proofStatus", "reasonIfNotGiven", "recordedAt", "scheduleId", "scheduledAt" FROM "MedicationRecord";
DROP TABLE "MedicationRecord";
ALTER TABLE "new_MedicationRecord" RENAME TO "MedicationRecord";
CREATE UNIQUE INDEX "MedicationRecord_scheduleId_key" ON "MedicationRecord"("scheduleId");
CREATE UNIQUE INDEX "MedicationRecord_clientRequestId_key" ON "MedicationRecord"("clientRequestId");
CREATE INDEX "MedicationRecord_familyId_recordedAt_idx" ON "MedicationRecord"("familyId", "recordedAt");
CREATE INDEX "MedicationRecord_patientId_recordedAt_idx" ON "MedicationRecord"("patientId", "recordedAt");
CREATE INDEX "MedicationRecord_nurseUserId_idx" ON "MedicationRecord"("nurseUserId");
CREATE TABLE "new_MedicationSchedule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "medicationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "scheduledDate" TEXT NOT NULL,
    "scheduledTime" TEXT NOT NULL,
    "scheduledAtUtc" DATETIME,
    "careTimezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "cancelledAt" DATETIME,
    "cancelReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MedicationSchedule_medicationId_fkey" FOREIGN KEY ("medicationId") REFERENCES "Medication" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationSchedule_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MedicationSchedule_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "FamilyProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_MedicationSchedule" ("createdAt", "familyId", "id", "isActive", "label", "medicationId", "patientId", "scheduledDate", "scheduledTime", "status", "updatedAt") SELECT "createdAt", "familyId", "id", "isActive", "label", "medicationId", "patientId", "scheduledDate", "scheduledTime", "status", "updatedAt" FROM "MedicationSchedule";
DROP TABLE "MedicationSchedule";
ALTER TABLE "new_MedicationSchedule" RENAME TO "MedicationSchedule";
CREATE INDEX "MedicationSchedule_patientId_scheduledDate_idx" ON "MedicationSchedule"("patientId", "scheduledDate");
CREATE INDEX "MedicationSchedule_familyId_scheduledDate_idx" ON "MedicationSchedule"("familyId", "scheduledDate");
CREATE INDEX "MedicationSchedule_status_isActive_scheduledAtUtc_idx" ON "MedicationSchedule"("status", "isActive", "scheduledAtUtc");
CREATE UNIQUE INDEX "MedicationSchedule_medicationId_scheduledDate_scheduledTime_key" ON "MedicationSchedule"("medicationId", "scheduledDate", "scheduledTime");
CREATE TABLE "new_NurseProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "licenseNumber" TEXT,
    "qualification" TEXT,
    "qualificationStatus" TEXT NOT NULL DEFAULT 'DECLARED',
    "qualificationVerifiedAt" DATETIME,
    "specialization" TEXT,
    "shiftPreference" TEXT,
    "yearsExperience" INTEGER,
    "bio" TEXT,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NurseProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_NurseProfile" ("bio", "createdAt", "id", "isAvailable", "licenseNumber", "qualification", "shiftPreference", "specialization", "updatedAt", "userId", "yearsExperience") SELECT "bio", "createdAt", "id", "isAvailable", "licenseNumber", "qualification", "shiftPreference", "specialization", "updatedAt", "userId", "yearsExperience" FROM "NurseProfile";
DROP TABLE "NurseProfile";
ALTER TABLE "new_NurseProfile" RENAME TO "NurseProfile";
CREATE UNIQUE INDEX "NurseProfile_userId_key" ON "NurseProfile"("userId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "MedicationAudit_medicationId_createdAt_idx" ON "MedicationAudit"("medicationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MedicationReminderState_scheduleId_key" ON "MedicationReminderState"("scheduleId");

-- CreateIndex
CREATE INDEX "MedicationReminderState_resolvedAt_lastOverdueNotifiedAt_idx" ON "MedicationReminderState"("resolvedAt", "lastOverdueNotifiedAt");

-- CreateIndex
CREATE INDEX "InventoryTransaction_inventoryId_createdAt_idx" ON "InventoryTransaction"("inventoryId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryTransaction_familyId_createdAt_idx" ON "InventoryTransaction"("familyId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryTransaction_medicationRecordId_idx" ON "InventoryTransaction"("medicationRecordId");
