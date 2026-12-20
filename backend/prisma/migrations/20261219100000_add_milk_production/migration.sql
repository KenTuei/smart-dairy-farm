BEGIN;

CREATE TYPE "MilkSession" AS ENUM ('MORNING', 'EVENING');

CREATE TABLE "milk_productions" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "productionDate" DATE NOT NULL,
    "session" "MilkSession" NOT NULL,
    "quantityLitres" DECIMAL(6,2) NOT NULL,
    "submittedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedByUserId" UUID,

    CONSTRAINT "milk_productions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "milk_productions_quantityLitres_nonnegative_check" CHECK ("quantityLitres" >= 0)
);

CREATE UNIQUE INDEX "animals_farmId_id_key" ON "animals"("farmId", "id");

CREATE UNIQUE INDEX "milk_productions_active_farm_animal_date_session_key"
ON "milk_productions"("farmId", "animalId", "productionDate", "session")
WHERE "deletedAt" IS NULL;

CREATE INDEX "milk_productions_farmId_productionDate_session_idx"
ON "milk_productions"("farmId", "productionDate", "session");

CREATE INDEX "milk_productions_farmId_animalId_productionDate_idx"
ON "milk_productions"("farmId", "animalId", "productionDate");

ALTER TABLE "milk_productions"
ADD CONSTRAINT "milk_productions_farmId_fkey"
FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "milk_productions"
ADD CONSTRAINT "milk_productions_farmId_animalId_fkey"
FOREIGN KEY ("farmId", "animalId") REFERENCES "animals"("farmId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "milk_productions"
ADD CONSTRAINT "milk_productions_submittedByUserId_fkey"
FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "milk_productions"
ADD CONSTRAINT "milk_productions_deletedByUserId_fkey"
FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
