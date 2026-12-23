BEGIN;

CREATE TABLE "feeding_records" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "feedingDate" DATE NOT NULL,
    "feedingTime" VARCHAR(5) NOT NULL,
    "feedName" VARCHAR(120) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" VARCHAR(24) NOT NULL,
    "notes" TEXT,
    "recordedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feeding_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feeding_records_quantity_positive_check" CHECK ("quantity" > 0),
    CONSTRAINT "feeding_records_time_format_check" CHECK ("feedingTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

CREATE INDEX "feeding_records_farmId_feedingDate_feedingTime_idx"
ON "feeding_records"("farmId", "feedingDate", "feedingTime");

CREATE INDEX "feeding_records_farmId_animalId_feedingDate_idx"
ON "feeding_records"("farmId", "animalId", "feedingDate");

ALTER TABLE "feeding_records"
ADD CONSTRAINT "feeding_records_farmId_fkey"
FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "feeding_records"
ADD CONSTRAINT "feeding_records_farmId_animalId_fkey"
FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "feeding_records"
ADD CONSTRAINT "feeding_records_recordedByUserId_fkey"
FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
