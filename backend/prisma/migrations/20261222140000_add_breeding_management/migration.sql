BEGIN;

CREATE TYPE "BreedingCycleStatus" AS ENUM ('OPEN', 'PREGNANT', 'CLOSED');
CREATE TYPE "ExternalSireType" AS ENUM ('NATURAL_BULL', 'AI_SEMEN', 'BOTH');
CREATE TYPE "BreedingServiceMethod" AS ENUM ('NATURAL_MATING', 'AI');
CREATE TYPE "BreedingSireIdentityState" AS ENUM ('KNOWN', 'UNKNOWN');
CREATE TYPE "PregnancyCheckOutcome" AS ENUM ('PREGNANT', 'NOT_PREGNANT', 'INCONCLUSIVE');
CREATE TYPE "PregnancyCheckMethod" AS ENUM ('RECTAL_PALPATION', 'ULTRASOUND', 'OTHER');
CREATE TYPE "CalvingOutcome" AS ENUM ('NORMAL', 'ASSISTED', 'DYSTOCIA', 'ABORTION', 'OTHER');
CREATE TYPE "CalfBirthOutcome" AS ENUM ('LIVE', 'STILLBORN', 'DIED_AFTER_BIRTH', 'UNKNOWN');

-- Stop rather than silently assigning or repairing parentage when existing links cross farm boundaries.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "animal_relationships" AS relationship
        JOIN "animals" AS offspring ON offspring."id" = relationship."offspringId"
        JOIN "animals" AS parent ON parent."id" = relationship."parentId"
        WHERE offspring."farmId" <> parent."farmId"
    ) THEN
        RAISE EXCEPTION 'Breeding migration stopped: existing animal parentage links cross farm boundaries.';
    END IF;
END $$;

-- Preserve all existing registered-parent rows; derive only the new farm scope from the offspring after preflight.
ALTER TABLE "animal_relationships"
    ADD COLUMN "farmId" UUID,
    ADD COLUMN "externalSireId" UUID;

UPDATE "animal_relationships" AS relationship
SET "farmId" = offspring."farmId"
FROM "animals" AS offspring
WHERE offspring."id" = relationship."offspringId";

ALTER TABLE "animal_relationships"
    ALTER COLUMN "farmId" SET NOT NULL,
    ALTER COLUMN "parentId" DROP NOT NULL;

CREATE TABLE "external_sires" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sireType" "ExternalSireType" NOT NULL,
    "externalCode" TEXT,
    "breedName" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
    "createdByUserId" UUID NOT NULL,
    "deactivatedByUserId" UUID,
    "deactivatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "external_sires_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "external_sires_name_check" CHECK (btrim("name") <> ''),
    CONSTRAINT "external_sires_deactivation_check" CHECK (
        ("isActive" = TRUE AND "deactivatedByUserId" IS NULL AND "deactivatedAt" IS NULL) OR
        ("isActive" = FALSE AND "deactivatedByUserId" IS NOT NULL AND "deactivatedAt" IS NOT NULL)
    )
);

CREATE TABLE "breeding_cycles" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "startedOn" DATE NOT NULL,
    "status" "BreedingCycleStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMPTZ(3),
    "closureReason" TEXT,
    "notes" TEXT,
    "createdByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "breeding_cycles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "breeding_cycles_closed_at_check" CHECK (
        ("status" = 'CLOSED' AND "closedAt" IS NOT NULL) OR
        ("status" <> 'CLOSED' AND "closedAt" IS NULL)
    ),
    CONSTRAINT "breeding_cycles_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    ),
    CONSTRAINT "breeding_cycles_closure_reason_check" CHECK (
        "closureReason" IS NULL OR btrim("closureReason") <> ''
    )
);

CREATE TABLE "heat_records" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "breedingCycleId" UUID NOT NULL,
    "observedAt" TIMESTAMPTZ(3) NOT NULL,
    "observations" TEXT NOT NULL,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "heat_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "heat_records_observations_check" CHECK (btrim("observations") <> ''),
    CONSTRAINT "heat_records_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

CREATE TABLE "breeding_services" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "breedingCycleId" UUID NOT NULL,
    "serviceAt" TIMESTAMPTZ(3) NOT NULL,
    "method" "BreedingServiceMethod" NOT NULL,
    "sireIdentityState" "BreedingSireIdentityState" NOT NULL,
    "farmBullAnimalId" UUID,
    "externalSireId" UUID,
    "semenBatch" TEXT,
    "providerName" TEXT,
    "technicianName" TEXT,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "breeding_services_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "breeding_services_sire_source_check" CHECK (
        ("sireIdentityState" = 'KNOWN' AND num_nonnulls("farmBullAnimalId", "externalSireId") = 1) OR
        ("sireIdentityState" = 'UNKNOWN' AND "farmBullAnimalId" IS NULL AND "externalSireId" IS NULL)
    ),
    CONSTRAINT "breeding_services_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

CREATE TABLE "pregnancy_checks" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "breedingCycleId" UUID NOT NULL,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,
    "outcome" "PregnancyCheckOutcome" NOT NULL,
    "method" "PregnancyCheckMethod",
    "estimatedCalvingDate" DATE,
    "examinerName" TEXT,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "pregnancy_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pregnancy_checks_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

CREATE TABLE "calving_records" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "breedingCycleId" UUID NOT NULL,
    "pregnancyCheckId" UUID,
    "calvedAt" TIMESTAMPTZ(3) NOT NULL,
    "outcome" "CalvingOutcome" NOT NULL,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "calving_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "calving_records_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

CREATE TABLE "calf_births" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "breedingCycleId" UUID NOT NULL,
    "calvingRecordId" UUID NOT NULL,
    "sireServiceId" UUID,
    "birthOrder" INTEGER NOT NULL,
    "sex" "AnimalSex",
    "outcome" "CalfBirthOutcome" NOT NULL DEFAULT 'UNKNOWN',
    "registeredAnimalId" UUID,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "calf_births_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "calf_births_birth_order_check" CHECK ("birthOrder" > 0),
    CONSTRAINT "calf_births_not_dam_check" CHECK ("registeredAnimalId" IS NULL OR "registeredAnimalId" <> "animalId"),
    CONSTRAINT "calf_births_deleted_by_check" CHECK (
        ("deletedAt" IS NULL AND "deletedByUserId" IS NULL) OR
        ("deletedAt" IS NOT NULL AND "deletedByUserId" IS NOT NULL)
    )
);

-- Farm-scoped keys back the composite child references and prevent cross-farm links.
CREATE UNIQUE INDEX "external_sires_farmId_id_key" ON "external_sires"("farmId", "id");
CREATE UNIQUE INDEX "breeding_cycles_farmId_animalId_id_key" ON "breeding_cycles"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "heat_records_farmId_animalId_id_key" ON "heat_records"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "breeding_services_farmId_animalId_breedingCycleId_id_key" ON "breeding_services"("farmId", "animalId", "breedingCycleId", "id");
CREATE UNIQUE INDEX "pregnancy_checks_farmId_animalId_breedingCycleId_id_key" ON "pregnancy_checks"("farmId", "animalId", "breedingCycleId", "id");
CREATE UNIQUE INDEX "calving_records_farmId_animalId_id_key" ON "calving_records"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "calving_records_farmId_animalId_breedingCycleId_id_key" ON "calving_records"("farmId", "animalId", "breedingCycleId", "id");
CREATE UNIQUE INDEX "calving_records_farmId_animalId_breedingCycleId_key" ON "calving_records"("farmId", "animalId", "breedingCycleId");
CREATE UNIQUE INDEX "calf_births_farmId_animalId_id_key" ON "calf_births"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "calf_births_registeredAnimalId_key" ON "calf_births"("registeredAnimalId");
CREATE UNIQUE INDEX "calf_births_farmId_registeredAnimalId_key" ON "calf_births"("farmId", "registeredAnimalId");
CREATE UNIQUE INDEX "calf_births_farmId_calvingRecordId_birthOrder_key" ON "calf_births"("farmId", "calvingRecordId", "birthOrder");
CREATE INDEX "calf_births_farmId_animalId_breedingCycleId_sireServiceId_idx" ON "calf_births"("farmId", "animalId", "breedingCycleId", "sireServiceId");

-- At most one current cycle (OPEN or PREGNANT) per animal; closed and soft-deleted history remains unrestricted.
CREATE UNIQUE INDEX "breeding_cycles_one_current_per_animal_key"
    ON "breeding_cycles"("farmId", "animalId")
    WHERE "status" IN ('OPEN', 'PREGNANT') AND "deletedAt" IS NULL;

CREATE INDEX "external_sires_farmId_isActive_sireType_idx" ON "external_sires"("farmId", "isActive", "sireType");
CREATE INDEX "external_sires_farmId_externalCode_idx" ON "external_sires"("farmId", "externalCode");
CREATE INDEX "breeding_cycles_farmId_animalId_status_startedOn_idx" ON "breeding_cycles"("farmId", "animalId", "status", "startedOn");
CREATE INDEX "heat_records_farmId_animalId_observedAt_id_idx" ON "heat_records"("farmId", "animalId", "observedAt", "id");
CREATE INDEX "heat_records_farmId_breedingCycleId_observedAt_id_idx" ON "heat_records"("farmId", "breedingCycleId", "observedAt", "id");
CREATE INDEX "breeding_services_farmId_animalId_serviceAt_id_idx" ON "breeding_services"("farmId", "animalId", "serviceAt", "id");
CREATE INDEX "breeding_services_farmId_breedingCycleId_serviceAt_id_idx" ON "breeding_services"("farmId", "breedingCycleId", "serviceAt", "id");
CREATE INDEX "breeding_services_farmId_farmBullAnimalId_serviceAt_idx" ON "breeding_services"("farmId", "farmBullAnimalId", "serviceAt");
CREATE INDEX "breeding_services_farmId_externalSireId_serviceAt_idx" ON "breeding_services"("farmId", "externalSireId", "serviceAt");
CREATE INDEX "pregnancy_checks_farmId_animalId_checkedAt_id_idx" ON "pregnancy_checks"("farmId", "animalId", "checkedAt", "id");
CREATE INDEX "pregnancy_checks_farmId_breedingCycleId_checkedAt_id_idx" ON "pregnancy_checks"("farmId", "breedingCycleId", "checkedAt", "id");
CREATE INDEX "pregnancy_checks_farmId_outcome_estimatedCalvingDate_idx" ON "pregnancy_checks"("farmId", "outcome", "estimatedCalvingDate");
CREATE INDEX "calving_records_farmId_animalId_calvedAt_id_idx" ON "calving_records"("farmId", "animalId", "calvedAt", "id");
CREATE INDEX "calving_records_farmId_breedingCycleId_calvedAt_idx" ON "calving_records"("farmId", "breedingCycleId", "calvedAt");
CREATE INDEX "animal_relationships_farmId_parentId_idx" ON "animal_relationships"("farmId", "parentId");
CREATE INDEX "animal_relationships_farmId_externalSireId_idx" ON "animal_relationships"("farmId", "externalSireId");

ALTER TABLE "animal_relationships"
    DROP CONSTRAINT "animal_relationships_offspringId_fkey",
    DROP CONSTRAINT "animal_relationships_parentId_fkey",
    ADD CONSTRAINT "animal_relationships_farmId_fkey"
        FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_relationships_farmId_offspringId_fkey"
        FOREIGN KEY ("farmId", "offspringId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_relationships_farmId_parentId_fkey"
        FOREIGN KEY ("farmId", "parentId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_relationships_farmId_externalSireId_fkey"
        FOREIGN KEY ("farmId", "externalSireId") REFERENCES "external_sires"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_relationships_parent_source_check" CHECK (
        ("parentId" IS NOT NULL AND "externalSireId" IS NULL) OR
        ("parentId" IS NULL AND "externalSireId" IS NOT NULL AND "relationshipType" = 'SIRE')
    );

ALTER TABLE "external_sires"
    ADD CONSTRAINT "external_sires_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "external_sires_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "external_sires_deactivatedByUserId_fkey" FOREIGN KEY ("deactivatedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "breeding_cycles"
    ADD CONSTRAINT "breeding_cycles_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_cycles_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_cycles_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_cycles_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "heat_records"
    ADD CONSTRAINT "heat_records_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "heat_records_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "heat_records_farmId_animalId_breedingCycleId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId") REFERENCES "breeding_cycles"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "heat_records_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "heat_records_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "breeding_services"
    ADD CONSTRAINT "breeding_services_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_farmId_animalId_breedingCycleId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId") REFERENCES "breeding_cycles"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_farmId_farmBullAnimalId_fkey" FOREIGN KEY ("farmId", "farmBullAnimalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_farmId_externalSireId_fkey" FOREIGN KEY ("farmId", "externalSireId") REFERENCES "external_sires"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "breeding_services_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pregnancy_checks"
    ADD CONSTRAINT "pregnancy_checks_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "pregnancy_checks_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "pregnancy_checks_farmId_animalId_breedingCycleId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId") REFERENCES "breeding_cycles"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "pregnancy_checks_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "pregnancy_checks_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "calving_records"
    ADD CONSTRAINT "calving_records_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calving_records_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calving_records_farmId_animalId_breedingCycleId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId") REFERENCES "breeding_cycles"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calving_records_farmId_animalId_breedingCycleId_pregnancyCheckId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "pregnancyCheckId") REFERENCES "pregnancy_checks"("farmId", "animalId", "breedingCycleId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calving_records_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calving_records_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "calf_births"
    ADD CONSTRAINT "calf_births_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_farmId_animalId_fkey" FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_farmId_animalId_breedingCycleId_calvingRecordId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "calvingRecordId") REFERENCES "calving_records"("farmId", "animalId", "breedingCycleId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_farmId_animalId_breedingCycleId_sireServiceId_fkey" FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "sireServiceId") REFERENCES "breeding_services"("farmId", "animalId", "breedingCycleId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_farmId_registeredAnimalId_fkey" FOREIGN KEY ("farmId", "registeredAnimalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "calf_births_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A calf's optional sire service is constrained to the same farm, dam and cycle as its calving record.
-- A null sireServiceId is retained where individual sire attribution is genuinely unknown.
-- Sire compatibility triggers protect direct SQL writes and later sire catalogue edits; future application write actions must validate these rules transactionally too.
CREATE FUNCTION "validate_breeding_service_sire_source"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    "resolvedSireType" "ExternalSireType";
    "resolvedBullSex" "AnimalSex";
BEGIN
    IF NEW."sireIdentityState" = 'KNOWN' AND NEW."externalSireId" IS NOT NULL THEN
        SELECT sire."sireType" INTO "resolvedSireType"
        FROM "external_sires" AS sire
        WHERE sire."farmId" = NEW."farmId" AND sire."id" = NEW."externalSireId"
        FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Breeding service external sire was not found in the same farm.';
        END IF;
        IF (NEW."method" = 'NATURAL_MATING' AND "resolvedSireType" NOT IN ('NATURAL_BULL', 'BOTH')) OR
           (NEW."method" = 'AI' AND "resolvedSireType" NOT IN ('AI_SEMEN', 'BOTH')) THEN
            RAISE EXCEPTION 'External sire type is incompatible with the breeding service method.';
        END IF;
    END IF;

    IF NEW."sireIdentityState" = 'KNOWN' AND NEW."farmBullAnimalId" IS NOT NULL THEN
        IF NEW."method" = 'AI' THEN
            RAISE EXCEPTION 'AI services cannot reference a registered farm bull.';
        END IF;
        SELECT animal."sex" INTO "resolvedBullSex"
        FROM "animals" AS animal
        WHERE animal."farmId" = NEW."farmId" AND animal."id" = NEW."farmBullAnimalId";
        IF NOT FOUND OR "resolvedBullSex" <> 'MALE' THEN
            RAISE EXCEPTION 'Natural mating farm sire must be a registered same-farm male animal.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "breeding_services_validate_sire_source"
BEFORE INSERT OR UPDATE OF "method", "sireIdentityState", "farmBullAnimalId", "externalSireId"
ON "breeding_services"
FOR EACH ROW EXECUTE FUNCTION "validate_breeding_service_sire_source"();

-- Reject a sire type edit that would reinterpret any existing service, including soft-deleted history.
CREATE FUNCTION "prevent_incompatible_external_sire_type_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."sireType" IS DISTINCT FROM OLD."sireType" AND EXISTS (
        SELECT 1
        FROM "breeding_services" AS service
        WHERE service."farmId" = OLD."farmId"
          AND service."externalSireId" = OLD."id"
          AND NOT (
              (service."method" = 'NATURAL_MATING' AND NEW."sireType" IN ('NATURAL_BULL', 'BOTH')) OR
              (service."method" = 'AI' AND NEW."sireType" IN ('AI_SEMEN', 'BOTH'))
          )
    ) THEN
        RAISE EXCEPTION 'External sire type change would invalidate an existing breeding service.';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "external_sires_preserve_service_compatibility"
BEFORE UPDATE OF "sireType" ON "external_sires"
FOR EACH ROW EXECUTE FUNCTION "prevent_incompatible_external_sire_type_change"();

-- Outcome compatibility is intentionally checked by the future transactional calving workflow.
-- No trigger is used: correcting an old pregnancy check must not mutate historical calving records.

COMMIT;
