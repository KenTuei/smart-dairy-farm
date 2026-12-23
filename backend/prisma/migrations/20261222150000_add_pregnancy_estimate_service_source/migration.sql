BEGIN;

-- The optional service reference is estimate provenance: null permits a manually entered date,
-- while a non-null value identifies the explicitly selected service used by application code.
ALTER TABLE "pregnancy_checks"
    ADD COLUMN "estimatedFromServiceId" UUID;

-- A sourced estimate must also retain its calculated calendar date. Manual estimates remain valid
-- with a null source, and pregnancy checks may omit an estimate entirely.
ALTER TABLE "pregnancy_checks"
    ADD CONSTRAINT "pregnancy_checks_estimate_source_requires_date_check"
        CHECK ("estimatedFromServiceId" IS NULL OR "estimatedCalvingDate" IS NOT NULL);

CREATE INDEX "pregnancy_checks_farmId_animalId_breedingCycleId_estimatedFromServiceId_idx"
    ON "pregnancy_checks"("farmId", "animalId", "breedingCycleId", "estimatedFromServiceId");

-- Preserve same-farm, same-female and same-cycle provenance for a selected service.
ALTER TABLE "pregnancy_checks"
    ADD CONSTRAINT "pregnancy_checks_farmId_animalId_breedingCycleId_estimatedFromServiceId_fkey"
        FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "estimatedFromServiceId")
        REFERENCES "breeding_services"("farmId", "animalId", "breedingCycleId", "id")
        ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
