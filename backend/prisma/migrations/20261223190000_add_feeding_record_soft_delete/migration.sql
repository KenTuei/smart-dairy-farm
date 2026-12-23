BEGIN;

ALTER TABLE "feeding_records"
ADD COLUMN "deletedAt" TIMESTAMPTZ(3),
ADD COLUMN "deletedByUserId" UUID;

ALTER TABLE "feeding_records"
ADD CONSTRAINT "feeding_records_deletedByUserId_fkey"
FOREIGN KEY ("deletedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "feeding_records_farmId_deletedAt_idx"
ON "feeding_records"("farmId", "deletedAt");

COMMIT;
