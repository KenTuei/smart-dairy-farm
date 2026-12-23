BEGIN;

CREATE TYPE "AnimalLifecycleEventType" AS ENUM (
    'SALE',
    'DEATH',
    'TRANSFER_OUT',
    'MISSING',
    'CULLING',
    'MISSING_RECOVERY'
);

CREATE TABLE "animal_lifecycle_events" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "eventType" "AnimalLifecycleEventType" NOT NULL,
    "eventDate" DATE NOT NULL,
    "salePrice" DECIMAL(12,2),
    "saleCurrency" VARCHAR(3) DEFAULT 'KES',
    "buyerName" TEXT,
    "saleDestination" TEXT,
    "deathCause" TEXT,
    "transferDestination" TEXT,
    "receivingParty" TEXT,
    "reason" TEXT,
    "circumstances" TEXT,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "supersedesEventId" UUID,
    "correctionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "animal_lifecycle_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "animal_lifecycle_events_sale_price_nonnegative_check"
        CHECK ("salePrice" IS NULL OR "salePrice" >= 0),
    CONSTRAINT "animal_lifecycle_events_sale_currency_format_check"
        CHECK ("saleCurrency" IS NULL OR "saleCurrency" ~ '^[A-Z]{3}$'),
    CONSTRAINT "animal_lifecycle_events_details_check" CHECK (
        CASE "eventType"
            WHEN 'SALE' THEN
                "saleCurrency" IS NOT NULL AND
                "deathCause" IS NULL AND "transferDestination" IS NULL AND
                "receivingParty" IS NULL AND "reason" IS NULL AND "circumstances" IS NULL
            WHEN 'DEATH' THEN
                "salePrice" IS NULL AND "saleCurrency" IS NULL AND
                "buyerName" IS NULL AND "saleDestination" IS NULL AND
                "transferDestination" IS NULL AND "receivingParty" IS NULL AND
                "reason" IS NULL AND "circumstances" IS NULL
            WHEN 'TRANSFER_OUT' THEN
                "salePrice" IS NULL AND "saleCurrency" IS NULL AND
                "buyerName" IS NULL AND "saleDestination" IS NULL AND
                "deathCause" IS NULL AND "transferDestination" IS NOT NULL AND
                btrim("transferDestination") <> '' AND "circumstances" IS NULL
            WHEN 'MISSING' THEN
                "salePrice" IS NULL AND "saleCurrency" IS NULL AND
                "buyerName" IS NULL AND "saleDestination" IS NULL AND
                "deathCause" IS NULL AND "transferDestination" IS NULL AND
                "receivingParty" IS NULL AND "reason" IS NULL
            WHEN 'CULLING' THEN
                "salePrice" IS NULL AND "saleCurrency" IS NULL AND
                "buyerName" IS NULL AND "saleDestination" IS NULL AND
                "deathCause" IS NULL AND "transferDestination" IS NULL AND
                "receivingParty" IS NULL AND "circumstances" IS NULL AND
                "reason" IS NOT NULL AND btrim("reason") <> ''
            WHEN 'MISSING_RECOVERY' THEN
                "salePrice" IS NULL AND "saleCurrency" IS NULL AND
                "buyerName" IS NULL AND "saleDestination" IS NULL AND
                "deathCause" IS NULL AND "transferDestination" IS NULL AND
                "receivingParty" IS NULL AND "circumstances" IS NULL AND
                "reason" IS NOT NULL AND btrim("reason") <> ''
            ELSE FALSE
        END
    ),
    CONSTRAINT "animal_lifecycle_events_correction_reason_check" CHECK (
        ("supersedesEventId" IS NULL AND "correctionReason" IS NULL) OR
        ("supersedesEventId" IS NOT NULL AND "supersedesEventId" <> "id" AND
         "correctionReason" IS NOT NULL AND btrim("correctionReason") <> '')
    )
);

CREATE UNIQUE INDEX "animal_lifecycle_events_farmId_animalId_id_key"
    ON "animal_lifecycle_events"("farmId", "animalId", "id");
CREATE UNIQUE INDEX "animal_lifecycle_events_farmId_animalId_supersedesEventId_key"
    ON "animal_lifecycle_events"("farmId", "animalId", "supersedesEventId");
CREATE INDEX "animal_lifecycle_events_farmId_animalId_eventDate_id_idx"
    ON "animal_lifecycle_events"("farmId", "animalId", "eventDate", "id");
CREATE INDEX "animal_lifecycle_events_farmId_eventType_eventDate_idx"
    ON "animal_lifecycle_events"("farmId", "eventType", "eventDate");

ALTER TABLE "animal_status_history"
    ADD COLUMN "farmId" UUID,
    ADD COLUMN "actorUserId" UUID,
    ADD COLUMN "lifecycleEventId" UUID;

UPDATE "animal_status_history" AS history
SET "farmId" = animal."farmId"
FROM "animals" AS animal
WHERE animal."id" = history."animalId";

ALTER TABLE "animal_status_history"
    ALTER COLUMN "farmId" SET NOT NULL;

DROP INDEX "animal_status_history_animalId_changedAt_idx";
CREATE INDEX "animal_status_history_farmId_animalId_changedAt_idx"
    ON "animal_status_history"("farmId", "animalId", "changedAt");
CREATE INDEX "animal_status_history_farmId_actorUserId_changedAt_idx"
    ON "animal_status_history"("farmId", "actorUserId", "changedAt");

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "animal_identifiers" AS identifier
        JOIN "animals" AS animal ON animal."id" = identifier."animalId"
        WHERE identifier."farmId" <> animal."farmId"
    ) THEN
        RAISE EXCEPTION 'Animal lifecycle migration stopped: existing animal identifier farm links are inconsistent.';
    END IF;
END $$;

ALTER TABLE "animal_lifecycle_events"
    ADD CONSTRAINT "animal_lifecycle_events_farmId_fkey"
        FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_lifecycle_events_farmId_animalId_fkey"
        FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_lifecycle_events_recordedByUserId_fkey"
        FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_lifecycle_events_correction_fkey"
        FOREIGN KEY ("farmId", "animalId", "supersedesEventId")
        REFERENCES "animal_lifecycle_events"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "animal_status_history"
    DROP CONSTRAINT "animal_status_history_animalId_fkey",
    ADD CONSTRAINT "animal_status_history_farmId_fkey"
        FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_status_history_farmId_animalId_fkey"
        FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_status_history_actorUserId_fkey"
        FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "animal_status_history_farmId_animalId_lifecycleEventId_fkey"
        FOREIGN KEY ("farmId", "animalId", "lifecycleEventId")
        REFERENCES "animal_lifecycle_events"("farmId", "animalId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "animal_identifiers"
    DROP CONSTRAINT "animal_identifiers_animalId_fkey",
    ADD CONSTRAINT "animal_identifiers_farmId_animalId_fkey"
        FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "animal_photos"
    DROP CONSTRAINT "animal_photos_animalId_fkey",
    ADD CONSTRAINT "animal_photos_animalId_fkey"
        FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "animal_relationships"
    DROP CONSTRAINT "animal_relationships_offspringId_fkey",
    ADD CONSTRAINT "animal_relationships_offspringId_fkey"
        FOREIGN KEY ("offspringId") REFERENCES "animals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "import_rows"
    DROP CONSTRAINT "import_rows_animalId_fkey",
    ADD CONSTRAINT "import_rows_animalId_fkey"
        FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
