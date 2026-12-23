/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS static schema/migration checks. */
// These assertions inspect source text only. They are not PostgreSQL integration tests and do not prove
// that migration SQL executes or that PostgreSQL accepts/rejects representative data as intended.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const schema = fs.readFileSync(path.join(root, "backend/prisma/schema.prisma"), "utf8");
const migration = fs.readFileSync(path.join(root, "backend/prisma/migrations/20261222140000_add_breeding_management/migration.sql"), "utf8");
const initialMigration = fs.readFileSync(path.join(root, "backend/prisma/migrations/20261217135230_init_dairy_farm/migration.sql"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

function check(name, condition) {
  assert.ok(condition, name);
}

function modelBlock(name) {
  const start = schema.indexOf(`model ${name} {`);
  assert.notEqual(start, -1, `model ${name} exists`);
  const end = schema.indexOf("\n}", start);
  assert.notEqual(end, -1, `model ${name} closes`);
  return schema.slice(start, end + 2);
}

for (const model of ["BreedingCycle", "HeatRecord", "BreedingService", "PregnancyCheck", "CalvingRecord", "CalfBirth", "ExternalSire"]) {
  check(`${model} exists in Prisma schema`, new RegExp(`model ${model} \\{`).test(schema));
  check(`${model} is created by the migration`, migration.includes(`CREATE TABLE "${model.replace(/[A-Z]/g, (letter, offset) => `${offset ? "_" : ""}${letter.toLowerCase()}`)}s"`));
}

const preflight = migration.indexOf("Breeding migration stopped: existing animal parentage links cross farm boundaries.");
const parentageColumnAdd = migration.indexOf('ADD COLUMN "farmId" UUID', preflight);
const parentageBackfill = migration.indexOf('SET "farmId" = offspring."farmId"');
check("cross-farm parentage preflight precedes parentage alteration and backfill", preflight >= 0 && parentageColumnAdd > preflight && parentageBackfill > parentageColumnAdd);
check("parentage farmId is backfilled from offspring", /UPDATE "animal_relationships"[\s\S]*?SET "farmId" = offspring\."farmId"/.test(migration));
check("existing parentage rows and parent values are not deleted or dropped", !/DROP TABLE "animal_relationships"|DROP COLUMN "parentId"|DELETE FROM "animal_relationships"/.test(migration));
check("parent and offspring use same-farm composite foreign keys", migration.includes('FOREIGN KEY ("farmId", "offspringId") REFERENCES "animals"("farmId", "id")') && migration.includes('FOREIGN KEY ("farmId", "parentId") REFERENCES "animals"("farmId", "id")'));
check("external sire parentage is farm-scoped and SIRE-only", migration.includes('FOREIGN KEY ("farmId", "externalSireId") REFERENCES "external_sires"("farmId", "id")') && /animal_relationships_parent_source_check[\s\S]*?"relationshipType" = 'SIRE'/.test(migration));
check("one DAM/SIRE relation per offspring remains represented", modelBlock("AnimalRelationship").includes("@@unique([offspringId, relationshipType])") && initialMigration.includes('"animal_relationships_offspringId_relationshipType_key"'));

const service = modelBlock("BreedingService");
check("sire identity enum and required field are present in schema and migration", schema.includes("enum BreedingSireIdentityState") && service.includes("sireIdentityState  BreedingSireIdentityState") && migration.includes('CREATE TYPE "BreedingSireIdentityState"'));
check("known services require exactly one source and unknown services require none", /"sireIdentityState" = 'KNOWN' AND num_nonnulls\("farmBullAnimalId", "externalSireId"\) = 1/.test(migration) && /"sireIdentityState" = 'UNKNOWN' AND "farmBullAnimalId" IS NULL AND "externalSireId" IS NULL/.test(migration));
check("service trigger checks external sire type and registered bull sex", migration.includes('CREATE TRIGGER "breeding_services_validate_sire_source"') && migration.includes("'NATURAL_BULL', 'BOTH'") && migration.includes("'AI_SEMEN', 'BOTH'") && migration.includes("resolvedBullSex"));
check("external sire type updates cannot invalidate existing service history", migration.includes('CREATE TRIGGER "external_sires_preserve_service_compatibility"') && migration.includes("including soft-deleted history"));
check("AI is explicitly denied a registered farm bull", /NEW\."method" = 'AI'[\s\S]*?AI services cannot reference a registered farm bull/.test(migration));

const calfBirth = modelBlock("CalfBirth");
const calving = modelBlock("CalvingRecord");
check("individual calf has optional sire service tied to same farm, dam and cycle", calfBirth.includes("sireServiceId       String?") && calfBirth.includes("breedingCycleId     String") && calfBirth.includes("BreedingService? @relation(fields: [farmId, animalId, breedingCycleId, sireServiceId]") && migration.includes('FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "sireServiceId") REFERENCES "breeding_services"("farmId", "animalId", "breedingCycleId", "id")'));
check("calf's calving record is constrained to the same farm, dam and cycle", calfBirth.includes("CalvingRecord @relation(fields: [farmId, animalId, breedingCycleId, calvingRecordId]") && calving.includes("@@unique([farmId, animalId, breedingCycleId, id])") && migration.includes('FOREIGN KEY ("farmId", "animalId", "breedingCycleId", "calvingRecordId") REFERENCES "calving_records"("farmId", "animalId", "breedingCycleId", "id")'));
check("calf sire FK target and lookup index are declared", service.includes("@@unique([farmId, animalId, breedingCycleId, id])") && calfBirth.includes("@@index([farmId, animalId, breedingCycleId, sireServiceId])") && migration.includes('CREATE INDEX "calf_births_farmId_animalId_breedingCycleId_sireServiceId_idx"'));
check("calf registration remains same-farm constrained and unique", calfBirth.includes("registeredAnimalId  String?          @unique") && calfBirth.includes("@@unique([farmId, registeredAnimalId])") && migration.includes('FOREIGN KEY ("farmId", "registeredAnimalId") REFERENCES "animals"("farmId", "id")') && migration.includes('"calf_births_registeredAnimalId_key"'));
check("multiple calves and positive unique birth order are supported", calfBirth.includes("@@unique([farmId, calvingRecordId, birthOrder])") && migration.includes('"calf_births_farmId_calvingRecordId_birthOrder_key"') && migration.includes('CHECK ("birthOrder" > 0)'));

check("only one non-deleted OPEN or PREGNANT cycle per animal is structurally declared", /breeding_cycles_one_current_per_animal_key[\s\S]*?WHERE "status" IN \('OPEN', 'PREGNANT'\) AND "deletedAt" IS NULL/.test(migration));
check("pregnancy outcome validation is documented for the future transaction, without a trigger", /Future write workflows must verify PREGNANT transactionally/.test(schema) && migration.includes("future transactional calving workflow") && !migration.includes("pregnancy_check_outcome_trigger"));
check("gestation estimate and actual calving timestamp remain separate", schema.includes("estimatedCalvingDate  DateTime?              @db.Date") && schema.includes("calvedAt              DateTime       @db.Timestamptz(3)"));
check("historical foreign keys use RESTRICT", /REFERENCES "animals"\("farmId", "id"\) ON DELETE RESTRICT/.test(migration) && /REFERENCES "breeding_services"\("farmId", "animalId", "breedingCycleId", "id"\) ON DELETE RESTRICT/.test(migration));
check("migration remains transaction wrapped and test command is explicitly static", migration.trimStart().startsWith("BEGIN;") && migration.trimEnd().endsWith("COMMIT;") && packageJson.scripts["test:breeding:schema"] === "node scripts/test-breeding-schema.cjs");

console.log("Breeding schema and migration static integrity checks passed (source-text checks only; not PostgreSQL integration verification).");
