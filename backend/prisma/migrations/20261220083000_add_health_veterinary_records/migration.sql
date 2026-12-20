BEGIN;

-- CreateEnum
CREATE TYPE "HealthEpisodeStatus" AS ENUM ('OPEN', 'MONITORING', 'RECOVERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "HealthSeverity" AS ENUM ('MILD', 'MODERATE', 'SEVERE', 'CRITICAL');

-- CreateEnum
CREATE TYPE "PreventiveCareType" AS ENUM ('VACCINATION', 'DEWORMING', 'TICK_CONTROL', 'PARASITE_CONTROL', 'OTHER');

-- CreateEnum
CREATE TYPE "HealthFollowUpOutcome" AS ENUM ('IMPROVING', 'NO_CHANGE', 'WORSENED', 'RECOVERED', 'OTHER');

-- CreateTable
CREATE TABLE "animal_health_episodes" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "reportedByUserId" UUID NOT NULL,
    "observedAt" TIMESTAMPTZ(3) NOT NULL,
    "severity" "HealthSeverity",
    "symptoms" TEXT NOT NULL,
    "observations" TEXT,
    "status" "HealthEpisodeStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "animal_health_episodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "veterinary_visits" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "healthEpisodeId" UUID,
    "submittedByUserId" UUID NOT NULL,
    "visitedAt" TIMESTAMPTZ(3) NOT NULL,
    "providerName" TEXT,
    "clinicName" TEXT,
    "providerContact" TEXT,
    "findings" TEXT NOT NULL,
    "diagnosis" TEXT,
    "recommendations" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "veterinary_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_treatments" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "healthEpisodeId" UUID,
    "submittedByUserId" UUID NOT NULL,
    "treatmentName" TEXT NOT NULL,
    "medicationName" TEXT,
    "dosage" TEXT,
    "route" TEXT,
    "frequency" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "instructions" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "health_treatments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treatment_administrations" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "treatmentId" UUID NOT NULL,
    "administeredByUserId" UUID NOT NULL,
    "administeredAt" TIMESTAMPTZ(3) NOT NULL,
    "dose" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "treatment_administrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preventive_care_records" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "submittedByUserId" UUID NOT NULL,
    "careType" "PreventiveCareType" NOT NULL,
    "productName" TEXT,
    "productBatch" TEXT,
    "administeredAt" TIMESTAMPTZ(3) NOT NULL,
    "nextDueAt" TIMESTAMPTZ(3),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "preventive_care_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_follow_ups" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "healthEpisodeId" UUID NOT NULL,
    "submittedByUserId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "observations" TEXT,
    "outcome" "HealthFollowUpOutcome",
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "health_follow_ups_pkey" PRIMARY KEY ("id")
);

-- Preserve deletion attribution and protect date/medication consistency.
ALTER TABLE "animal_health_episodes"
    ADD CONSTRAINT "animal_health_episodes_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

ALTER TABLE "veterinary_visits"
    ADD CONSTRAINT "veterinary_visits_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

ALTER TABLE "health_treatments"
    ADD CONSTRAINT "health_treatments_end_date_check"
    CHECK ("endDate" IS NULL OR "endDate" >= "startDate"),
    ADD CONSTRAINT "health_treatments_medication_details_check"
    CHECK ("medicationName" IS NOT NULL OR ("dosage" IS NULL AND "route" IS NULL AND "frequency" IS NULL)),
    ADD CONSTRAINT "health_treatments_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

ALTER TABLE "treatment_administrations"
    ADD CONSTRAINT "treatment_administrations_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

ALTER TABLE "preventive_care_records"
    ADD CONSTRAINT "preventive_care_records_next_due_check"
    CHECK ("nextDueAt" IS NULL OR "nextDueAt" >= "administeredAt"),
    ADD CONSTRAINT "preventive_care_records_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

ALTER TABLE "health_follow_ups"
    ADD CONSTRAINT "health_follow_ups_completed_outcome_check"
    CHECK ("outcome" IS NULL OR "completedAt" IS NOT NULL),
    ADD CONSTRAINT "health_follow_ups_deleted_at_user_check"
    CHECK (("deletedAt" IS NULL) = ("deletedByUserId" IS NULL));

-- CreateIndex
CREATE INDEX "animal_health_episodes_farmId_animalId_observedAt_idx" ON "animal_health_episodes"("farmId", "animalId", "observedAt");

-- CreateIndex
CREATE INDEX "animal_health_episodes_farmId_status_observedAt_idx" ON "animal_health_episodes"("farmId", "status", "observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "animal_health_episodes_farmId_animalId_id_key" ON "animal_health_episodes"("farmId", "animalId", "id");

-- CreateIndex
CREATE INDEX "veterinary_visits_farmId_animalId_visitedAt_idx" ON "veterinary_visits"("farmId", "animalId", "visitedAt");

-- CreateIndex
CREATE INDEX "veterinary_visits_farmId_healthEpisodeId_visitedAt_idx" ON "veterinary_visits"("farmId", "healthEpisodeId", "visitedAt");

-- CreateIndex
-- CreateIndex
CREATE INDEX "health_treatments_farmId_animalId_startDate_idx" ON "health_treatments"("farmId", "animalId", "startDate");

-- CreateIndex
CREATE INDEX "health_treatments_farmId_healthEpisodeId_startDate_idx" ON "health_treatments"("farmId", "healthEpisodeId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "health_treatments_farmId_animalId_id_key" ON "health_treatments"("farmId", "animalId", "id");

-- CreateIndex
CREATE INDEX "treatment_administrations_farmId_animalId_administeredAt_idx" ON "treatment_administrations"("farmId", "animalId", "administeredAt");

-- CreateIndex
CREATE INDEX "treatment_administrations_treatmentId_administeredAt_idx" ON "treatment_administrations"("treatmentId", "administeredAt");

-- CreateIndex
CREATE INDEX "preventive_care_records_farmId_animalId_administeredAt_idx" ON "preventive_care_records"("farmId", "animalId", "administeredAt");

-- CreateIndex
CREATE INDEX "preventive_care_records_farmId_careType_nextDueAt_idx" ON "preventive_care_records"("farmId", "careType", "nextDueAt");

-- CreateIndex
CREATE INDEX "health_follow_ups_farmId_animalId_scheduledAt_idx" ON "health_follow_ups"("farmId", "animalId", "scheduledAt");

-- CreateIndex
CREATE INDEX "health_follow_ups_farmId_healthEpisodeId_scheduledAt_idx" ON "health_follow_ups"("farmId", "healthEpisodeId", "scheduledAt");

-- AddForeignKey
ALTER TABLE "animal_health_episodes" ADD CONSTRAINT "animal_health_episodes_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_health_episodes" ADD CONSTRAINT "animal_health_episodes_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_health_episodes" ADD CONSTRAINT "animal_health_episodes_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_health_episodes" ADD CONSTRAINT "animal_health_episodes_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veterinary_visits" ADD CONSTRAINT "veterinary_visits_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veterinary_visits" ADD CONSTRAINT "veterinary_visits_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veterinary_visits" ADD CONSTRAINT "veterinary_visits_farmId_animalId_healthEpisodeId_fkey" FOREIGN KEY ("farmId", "animalId", "healthEpisodeId") REFERENCES "animal_health_episodes"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veterinary_visits" ADD CONSTRAINT "veterinary_visits_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veterinary_visits" ADD CONSTRAINT "veterinary_visits_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_treatments" ADD CONSTRAINT "health_treatments_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_treatments" ADD CONSTRAINT "health_treatments_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_treatments" ADD CONSTRAINT "health_treatments_farmId_animalId_healthEpisodeId_fkey" FOREIGN KEY ("farmId", "animalId", "healthEpisodeId") REFERENCES "animal_health_episodes"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_treatments" ADD CONSTRAINT "health_treatments_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_treatments" ADD CONSTRAINT "health_treatments_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_administrations" ADD CONSTRAINT "treatment_administrations_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_administrations" ADD CONSTRAINT "treatment_administrations_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_administrations" ADD CONSTRAINT "treatment_administrations_farmId_animalId_treatmentId_fkey" FOREIGN KEY ("farmId", "animalId", "treatmentId") REFERENCES "health_treatments"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_administrations" ADD CONSTRAINT "treatment_administrations_administeredByUserId_fkey" FOREIGN KEY ("administeredByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "treatment_administrations" ADD CONSTRAINT "treatment_administrations_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preventive_care_records" ADD CONSTRAINT "preventive_care_records_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preventive_care_records" ADD CONSTRAINT "preventive_care_records_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preventive_care_records" ADD CONSTRAINT "preventive_care_records_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preventive_care_records" ADD CONSTRAINT "preventive_care_records_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_follow_ups" ADD CONSTRAINT "health_follow_ups_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_follow_ups" ADD CONSTRAINT "health_follow_ups_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_follow_ups" ADD CONSTRAINT "health_follow_ups_farmId_animalId_healthEpisodeId_fkey" FOREIGN KEY ("farmId", "animalId", "healthEpisodeId") REFERENCES "animal_health_episodes"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_follow_ups" ADD CONSTRAINT "health_follow_ups_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_follow_ups" ADD CONSTRAINT "health_follow_ups_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;

