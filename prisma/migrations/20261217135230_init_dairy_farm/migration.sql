-- CreateEnum
CREATE TYPE "FarmRole" AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'VETERINARIAN', 'WORKER', 'VIEWER');

-- CreateEnum
CREATE TYPE "AnimalSex" AS ENUM ('FEMALE', 'MALE');

-- CreateEnum
CREATE TYPE "AnimalStatus" AS ENUM ('ACTIVE', 'SOLD', 'DECEASED', 'TRANSFERRED', 'MISSING', 'CULLED');

-- CreateEnum
CREATE TYPE "AnimalSource" AS ENUM ('BORN_ON_FARM', 'PURCHASED', 'TRANSFERRED_IN', 'OTHER');

-- CreateEnum
CREATE TYPE "IdentifierType" AS ENUM ('EAR_TAG', 'RFID', 'TATTOO', 'BRAND', 'OTHER');

-- CreateEnum
CREATE TYPE "ParentRelationshipType" AS ENUM ('DAM', 'SIRE');

-- CreateEnum
CREATE TYPE "ImportFileType" AS ENUM ('XLSX', 'CSV');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PENDING', 'VALIDATING', 'READY', 'IMPORTING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('PENDING', 'VALID', 'INVALID', 'IMPORTED', 'SKIPPED');

-- CreateTable
CREATE TABLE "farms" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
    "country" TEXT NOT NULL DEFAULT 'Kenya',
    "county" TEXT,
    "location" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "farms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_farm_memberships" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "role" "FarmRole" NOT NULL DEFAULT 'WORKER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_farm_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "breeds" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "breeds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animals" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "breedId" UUID,
    "animalCode" TEXT NOT NULL,
    "name" TEXT,
    "sex" "AnimalSex" NOT NULL,
    "dateOfBirth" DATE,
    "dateAcquired" DATE,
    "source" "AnimalSource" NOT NULL DEFAULT 'OTHER',
    "status" "AnimalStatus" NOT NULL DEFAULT 'ACTIVE',
    "color" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "animals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animal_identifiers" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "identifierType" "IdentifierType" NOT NULL,
    "value" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "validFrom" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validTo" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "animal_identifiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animal_photos" (
    "id" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "publicId" TEXT,
    "caption" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "animal_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animal_relationships" (
    "id" UUID NOT NULL,
    "offspringId" UUID NOT NULL,
    "parentId" UUID NOT NULL,
    "relationshipType" "ParentRelationshipType" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "animal_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animal_status_history" (
    "id" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "previousStatus" "AnimalStatus",
    "newStatus" "AnimalStatus" NOT NULL,
    "reason" TEXT,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "animal_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "uploadedByUserId" UUID NOT NULL,
    "confirmedByUserId" UUID,
    "fileType" "ImportFileType" NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "invalidRows" INTEGER NOT NULL DEFAULT 0,
    "importedRows" INTEGER NOT NULL DEFAULT 0,
    "storageKey" TEXT,
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_rows" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "animalId" UUID,
    "rowNumber" INTEGER NOT NULL,
    "rawData" JSONB NOT NULL,
    "validationErrors" JSONB,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "actorUserId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "farms_slug_key" ON "farms"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "user_farm_memberships_farmId_role_idx" ON "user_farm_memberships"("farmId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "user_farm_memberships_userId_farmId_key" ON "user_farm_memberships"("userId", "farmId");

-- CreateIndex
CREATE INDEX "breeds_farmId_isActive_idx" ON "breeds"("farmId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "breeds_farmId_name_key" ON "breeds"("farmId", "name");

-- CreateIndex
CREATE INDEX "animals_farmId_status_idx" ON "animals"("farmId", "status");

-- CreateIndex
CREATE INDEX "animals_farmId_sex_idx" ON "animals"("farmId", "sex");

-- CreateIndex
CREATE INDEX "animals_farmId_dateOfBirth_idx" ON "animals"("farmId", "dateOfBirth");

-- CreateIndex
CREATE INDEX "animals_breedId_idx" ON "animals"("breedId");

-- CreateIndex
CREATE UNIQUE INDEX "animals_farmId_animalCode_key" ON "animals"("farmId", "animalCode");

-- CreateIndex
CREATE INDEX "animal_identifiers_farmId_identifierType_value_idx" ON "animal_identifiers"("farmId", "identifierType", "value");

-- CreateIndex
CREATE INDEX "animal_identifiers_animalId_validTo_idx" ON "animal_identifiers"("animalId", "validTo");

-- CreateIndex
CREATE INDEX "animal_photos_animalId_sortOrder_idx" ON "animal_photos"("animalId", "sortOrder");

-- CreateIndex
CREATE INDEX "animal_relationships_parentId_idx" ON "animal_relationships"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "animal_relationships_offspringId_relationshipType_key" ON "animal_relationships"("offspringId", "relationshipType");

-- CreateIndex
CREATE INDEX "animal_status_history_animalId_changedAt_idx" ON "animal_status_history"("animalId", "changedAt");

-- CreateIndex
CREATE INDEX "import_batches_farmId_status_createdAt_idx" ON "import_batches"("farmId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "import_rows_batchId_status_idx" ON "import_rows"("batchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "import_rows_batchId_rowNumber_key" ON "import_rows"("batchId", "rowNumber");

-- CreateIndex
CREATE INDEX "audit_logs_farmId_createdAt_idx" ON "audit_logs"("farmId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "user_farm_memberships" ADD CONSTRAINT "user_farm_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_farm_memberships" ADD CONSTRAINT "user_farm_memberships_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "breeds" ADD CONSTRAINT "breeds_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animals" ADD CONSTRAINT "animals_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animals" ADD CONSTRAINT "animals_breedId_fkey" FOREIGN KEY ("breedId") REFERENCES "breeds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_identifiers" ADD CONSTRAINT "animal_identifiers_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_identifiers" ADD CONSTRAINT "animal_identifiers_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_photos" ADD CONSTRAINT "animal_photos_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_relationships" ADD CONSTRAINT "animal_relationships_offspringId_fkey" FOREIGN KEY ("offspringId") REFERENCES "animals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_relationships" ADD CONSTRAINT "animal_relationships_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "animals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_status_history" ADD CONSTRAINT "animal_status_history_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_confirmedByUserId_fkey" FOREIGN KEY ("confirmedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
