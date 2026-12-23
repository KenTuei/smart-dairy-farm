BEGIN;

CREATE TYPE "PreventiveCareRecurrenceUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS', 'YEARS');
CREATE TYPE "PreventiveCarePlanStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DEACTIVATED');
CREATE TYPE "PreventiveCareReminderStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'SUPERSEDED');

-- Composite target keys make reminder-to-record links farm and animal safe.
CREATE UNIQUE INDEX "preventive_care_records_farmId_animalId_id_key"
    ON "preventive_care_records"("farmId", "animalId", "id");

CREATE TABLE "preventive_care_plans" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "careType" "PreventiveCareType" NOT NULL,
    "description" TEXT NOT NULL,
    "productName" TEXT,
    "productReference" TEXT,
    "sourcePreventiveCareRecordId" UUID,
    "status" "PreventiveCarePlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "recurrenceInterval" INTEGER,
    "recurrenceUnit" "PreventiveCareRecurrenceUnit",
    "createdByUserId" UUID NOT NULL,
    "deactivatedByUserId" UUID,
    "deactivatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "preventive_care_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "preventive_care_plans_recurrence_pair_check" CHECK (
        ("recurrenceInterval" IS NULL AND "recurrenceUnit" IS NULL) OR
        ("recurrenceInterval" BETWEEN 1 AND 3650 AND "recurrenceUnit" IS NOT NULL)
    ),
    CONSTRAINT "preventive_care_plans_deactivation_check" CHECK (
        ("status" = 'DEACTIVATED' AND "deactivatedAt" IS NOT NULL AND "deactivatedByUserId" IS NOT NULL) OR
        ("status" <> 'DEACTIVATED' AND "deactivatedAt" IS NULL AND "deactivatedByUserId" IS NULL)
    ),
    CONSTRAINT "preventive_care_plans_description_check" CHECK (btrim("description") <> '')
);

CREATE TABLE "preventive_care_reminders" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "PreventiveCareReminderStatus" NOT NULL DEFAULT 'SCHEDULED',
    "completedAt" TIMESTAMPTZ(3),
    "preventiveCareRecordId" UUID,
    "supersedesReminderId" UUID,
    "createdByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "preventive_care_reminders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "preventive_care_reminders_completion_check" CHECK (
        ("status" = 'COMPLETED' AND "completedAt" IS NOT NULL AND "preventiveCareRecordId" IS NOT NULL) OR
        ("status" <> 'COMPLETED' AND "completedAt" IS NULL AND "preventiveCareRecordId" IS NULL)
    ),
    CONSTRAINT "preventive_care_reminders_supersedes_check" CHECK (
        "supersedesReminderId" IS NULL OR "supersedesReminderId" <> "id"
    ),
    CONSTRAINT "preventive_care_reminders_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "preventive_care_plans_farmId_animalId_id_key"
    ON "preventive_care_plans"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "preventive_care_plans_farmId_animalId_sourcePreventiveCareRecordId_key"
    ON "preventive_care_plans"("farmId", "animalId", "sourcePreventiveCareRecordId");
CREATE UNIQUE INDEX "preventive_care_plans_sourcePreventiveCareRecordId_key"
    ON "preventive_care_plans"("sourcePreventiveCareRecordId");
CREATE INDEX "preventive_care_plans_farmId_animalId_status_careType_idx"
    ON "preventive_care_plans"("farmId", "animalId", "status", "careType");

CREATE UNIQUE INDEX "preventive_care_reminders_farmId_animalId_id_key"
    ON "preventive_care_reminders"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "preventive_care_reminders_preventiveCareRecordId_key"
    ON "preventive_care_reminders"("preventiveCareRecordId");
CREATE UNIQUE INDEX "preventive_care_reminders_farmId_animalId_preventiveCareRecordId_key"
    ON "preventive_care_reminders"("farmId", "animalId", "preventiveCareRecordId");
CREATE UNIQUE INDEX "preventive_care_reminders_farmId_animalId_planId_id_key"
    ON "preventive_care_reminders"("farmId", "animalId", "planId", "id");
CREATE UNIQUE INDEX "preventive_care_reminders_one_scheduled_per_plan_key"
    ON "preventive_care_reminders"("farmId", "animalId", "planId")
    WHERE "status" = 'SCHEDULED' AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "preventive_care_reminders_farmId_animalId_supersedesReminderId_key"
    ON "preventive_care_reminders"("farmId", "animalId", "supersedesReminderId");
CREATE INDEX "preventive_care_reminders_farmId_status_dueDate_id_idx"
    ON "preventive_care_reminders"("farmId", "status", "dueDate", "id");
CREATE INDEX "preventive_care_reminders_farmId_animalId_dueDate_id_idx"
    ON "preventive_care_reminders"("farmId", "animalId", "dueDate", "id");

ALTER TABLE "preventive_care_plans"
    ADD CONSTRAINT "preventive_care_plans_farmId_fkey"
        FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_plans_farmId_animalId_fkey"
        FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_plans_createdByUserId_fkey"
        FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_plans_farmId_animalId_sourceRecord_fkey"
        FOREIGN KEY ("farmId", "animalId", "sourcePreventiveCareRecordId") REFERENCES "preventive_care_records"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_plans_deactivatedByUserId_fkey"
        FOREIGN KEY ("deactivatedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "preventive_care_reminders"
    ADD CONSTRAINT "preventive_care_reminders_farmId_fkey"
        FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_farmId_animalId_fkey"
        FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_farmId_animalId_planId_fkey"
        FOREIGN KEY ("farmId", "animalId", "planId") REFERENCES "preventive_care_plans"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_farmId_animalId_record_fkey"
        FOREIGN KEY ("farmId", "animalId", "preventiveCareRecordId") REFERENCES "preventive_care_records"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_farmId_animalId_supersedes_fkey"
        FOREIGN KEY ("farmId", "animalId", "planId", "supersedesReminderId") REFERENCES "preventive_care_reminders"("farmId", "animalId", "planId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_createdByUserId_fkey"
        FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "preventive_care_reminders_deletedByUserId_fkey"
        FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
