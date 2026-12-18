import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ImportStatus } from "@prisma/client";
import { animalImportColumns } from "@/backend/animals/bulk-import";
import { confirmAnimalImport, previewAnimalImport, type ConfirmImportState } from "@/backend/animals/bulk-import-actions";
import { registerAnimal } from "@/backend/animals/actions";
import { getImportBatch, getImportHistory } from "@/backend/animals/bulk-import-queries";
import { prisma } from "@/backend/db/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testFarmId = process.env.TEST_FARM_ID;
const parsedUrl = testDatabaseUrl ? new URL(testDatabaseUrl) : null;
if (!testDatabaseUrl) throw new Error("Set TEST_DATABASE_URL to a dedicated, disposable test database; integration tests did not run.");
if (!parsedUrl?.pathname.toLowerCase().includes("test")) throw new Error("TEST_DATABASE_URL database name must contain 'test'; integration tests stopped for safety.");
if (process.env.MAIN_DATABASE_URL && testDatabaseUrl === process.env.MAIN_DATABASE_URL) throw new Error("TEST_DATABASE_URL must differ from MAIN_DATABASE_URL.");
if (!testFarmId || !/^[0-9a-f-]{36}$/i.test(testFarmId)) throw new Error("Set TEST_FARM_ID to the UUID of the sole active farm in TEST_DATABASE_URL.");

const prefix = `bulk_it_${randomUUID().slice(0, 8)}_`;
const batchIds: string[] = [];
const breedIds: string[] = [];
const animalIds = new Set<string>();
let inactiveFarmId: string | undefined;
const triggerSuffix = randomUUID().replaceAll("-", "");
const triggerName = `bulk_import_it_${triggerSuffix}`;
const functionName = `bulk_import_it_fail_${triggerSuffix}`;
let triggerCreated = false;
let functionCreated = false;

const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`;
const csvFor = (records: Record<string, string>[]) => {
  const header = animalImportColumns.join(",");
  const rows = records.map((record) => animalImportColumns.map((key) => csvCell(record[key] ?? "")).join(","));
  return new File([[header, ...rows].join("\r\n")], `integration-${randomUUID()}.csv`, { type: "text/csv" });
};
const importRow = (animalCode: string, values: Partial<Record<(typeof animalImportColumns)[number], string>> = {}) => ({
  animal_code: animalCode,
  sex: "FEMALE",
  source: "OTHER",
  status: "ACTIVE",
  ...values,
});

async function preview(records: Record<string, string>[]) {
  const batchId = randomUUID();
  const form = new FormData();
  form.set("submissionId", batchId);
  form.set("file", csvFor(records));
  const result = await previewAnimalImport({ success: false, message: "" }, form);
  assert.equal(result.success, true, result.message);
  batchIds.push(batchId);
  return batchId;
}

async function confirm(batchId: string): Promise<ConfirmImportState> {
  const form = new FormData();
  form.set("confirmation", "yes");
  const result = await confirmAnimalImport(batchId, { success: false, message: "" }, form);
  if (result.success) {
    const rows = await prisma.importRow.findMany({ where: { batchId, batch: { farmId: testFarmId }, animalId: { not: null } }, select: { animalId: true } });
    for (const row of rows) if (row.animalId) animalIds.add(row.animalId);
  }
  return result;
}

async function submitIndividual(animalCode: string, identifier: string, identifierType = "EAR_TAG") {
  const form = new FormData();
  form.set("animalCode", animalCode);
  form.set("sex", "FEMALE");
  form.set("source", "OTHER");
  form.set("identifierType", identifierType);
  form.set("identifierValue", identifier);
  const result = await registerAnimal({ success: false, message: "", resetKey: 0 }, form);
  if (result.success) {
    const animal = await prisma.animal.findFirst({ where: { farmId: testFarmId, animalCode }, select: { id: true } });
    if (animal) animalIds.add(animal.id);
  }
  return result;
}

async function checkFarm() {
  const farms = await prisma.farm.findMany({ where: { isActive: true }, select: { id: true } });
  assert.equal(farms.length, 1, "The isolated integration database must have exactly one active farm.");
  assert.equal(farms[0].id, testFarmId, "TEST_FARM_ID must identify the sole active farm in the test database.");
}

async function addAnimal(animalCode: string, sex: "FEMALE" | "MALE" = "FEMALE") {
  const animal = await prisma.animal.create({ data: { farmId: testFarmId!, animalCode, sex, source: "OTHER" } });
  animalIds.add(animal.id);
  return animal;
}

async function addBreed(name: string) {
  const breed = await prisma.breed.create({ data: { farmId: testFarmId!, name } });
  breedIds.push(breed.id);
  return breed;
}

async function installRollbackTrigger() {
  await prisma.$executeRawUnsafe(`CREATE FUNCTION public."${functionName}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."status" = 'COMPLETED' AND OLD."status" = 'IMPORTING' THEN RAISE EXCEPTION 'injected bulk import integration failure'; END IF; RETURN NEW; END; $$`);
  functionCreated = true;
  await prisma.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" BEFORE UPDATE OF "status" ON "import_batches" FOR EACH ROW EXECUTE FUNCTION public."${functionName}"()`);
  triggerCreated = true;
}

export async function runBulkImportIntegrationTests() {
  await checkFarm();
  const index = await prisma.$queryRaw<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'animal_identifiers_active_farm_type_value_ci_key'`;
  assert.equal(index.length, 1, "Run prisma migrate deploy against the isolated test database before integration tests.");
  let passed = 0;
  const run = async (name: string, test: () => Promise<void>) => { await test(); passed++; console.log(`PASS ${name}`); };

  try {
    await run("confirm exact-case animal IDs, identifiers, import rows and parentage", async () => {
      const upper = `${prefix}HF-001`;
      const lower = `${prefix}hf-001`;
      const calf = `${prefix}CALF-001`;
      const batchId = await preview([
        importRow(upper, { sex: "MALE", identifier_type: "EAR_TAG", identifier_value: `${prefix}tag-upper` }),
        importRow(lower, { sex: "FEMALE", identifier_type: "EAR_TAG", identifier_value: `${prefix}tag-lower` }),
        importRow(calf, { dam_animal_code: lower, identifier_type: "RFID", identifier_value: `${prefix}rfid-calf` }),
      ]);
      const result = await confirm(batchId);
      assert.equal(result.success, true, result.message);
      const animals = await prisma.animal.findMany({ where: { farmId: testFarmId, animalCode: { in: [upper, lower, calf] } }, select: { id: true, animalCode: true } });
      assert.equal(animals.length, 3);
      const idByCode = new Map(animals.map((animal) => [animal.animalCode, animal.id]));
      assert.notEqual(idByCode.get(upper), idByCode.get(lower));
      const calfIdentifier = await prisma.animalIdentifier.findFirst({ where: { farmId: testFarmId, value: `${prefix}rfid-calf` } });
      assert.equal(calfIdentifier?.animalId, idByCode.get(calf));
      const relationship = await prisma.animalRelationship.findFirst({ where: { offspringId: idByCode.get(calf), relationshipType: "DAM" } });
      assert.equal(relationship?.parentId, idByCode.get(lower));
      const batch = await prisma.importBatch.findUnique({ where: { id: batchId }, include: { rows: true } });
      assert.equal(batch?.status, ImportStatus.COMPLETED);
      for (const row of batch!.rows) {
        const code = (row.rawData as Record<string, string>).animal_code;
        assert.equal(row.animalId, idByCode.get(code));
      }
    });

    await run("reject duplicate confirmation without creating duplicate animals", async () => {
      const code = `${prefix}DUP-CONFIRM`;
      const batchId = await preview([importRow(code)]);
      assert.equal((await confirm(batchId)).success, true);
      const second = await confirm(batchId);
      assert.equal(second.success, false);
      assert.equal(await prisma.animal.count({ where: { farmId: testFarmId, animalCode: code } }), 1);
    });

    await run("allow only one concurrent confirmation to create rows", async () => {
      const code = `${prefix}CONCURRENT`;
      const batchId = await preview([importRow(code)]);
      const results = await Promise.all([confirm(batchId), confirm(batchId)]);
      assert.equal(results.filter((result) => result.success).length, 1);
      assert.equal(await prisma.animal.count({ where: { farmId: testFarmId, animalCode: code } }), 1);
    });

    await run("enforce active identifier uniqueness across bulk and individual registration", async () => {
      const code = `${prefix}BULK-ID-OWNER`;
      const tag = `${prefix}cross-flow-tag`;
      const batchId = await preview([importRow(code, { identifier_type: "EAR_TAG", identifier_value: tag })]);
      assert.equal((await confirm(batchId)).success, true);
      const duplicate = await submitIndividual(`${prefix}INDIVIDUAL-DUP`, tag);
      assert.equal(duplicate.success, false);
      assert.ok(duplicate.fieldErrors?.identifierValue?.length);

      const racedTag = `${prefix}race-tag`;
      const raced = await Promise.all([
        submitIndividual(`${prefix}RACE-A`, racedTag),
        submitIndividual(`${prefix}RACE-B`, racedTag),
      ]);
      assert.equal(raced.filter((result) => result.success).length, 1);
      assert.equal(await prisma.animalIdentifier.count({ where: { farmId: testFarmId, identifierType: "EAR_TAG", value: racedTag, validTo: null } }), 1);

      const crossFlowTag = `${prefix}individual-bulk-race-tag`;
      const crossFlowBatch = await preview([importRow(`${prefix}BULK-RACE`, { identifier_type: "EAR_TAG", identifier_value: crossFlowTag })]);
      const [bulkResult, individualResult] = await Promise.all([
        confirm(crossFlowBatch),
        submitIndividual(`${prefix}INDIVIDUAL-RACE`, crossFlowTag),
      ]);
      assert.equal(Number(bulkResult.success) + Number(individualResult.success), 1);
      assert.equal(await prisma.animalIdentifier.count({ where: { farmId: testFarmId, identifierType: "EAR_TAG", value: crossFlowTag, validTo: null } }), 1);
      assert.equal(await prisma.animal.count({ where: { farmId: testFarmId, animalCode: { in: [`${prefix}BULK-RACE`, `${prefix}INDIVIDUAL-RACE`] } } }), 1);
    });

    await run("allow reassignment while retaining an end-dated identifier", async () => {
      const oldAnimal = await addAnimal(`${prefix}OLD-ID`);
      const tag = `${prefix}historical-tag`;
      await prisma.animalIdentifier.create({ data: { farmId: testFarmId!, animalId: oldAnimal.id, identifierType: "EAR_TAG", value: tag, validTo: new Date(Date.now() - 86_400_000) } });
      const registered = await submitIndividual(`${prefix}NEW-ID`, tag);
      assert.equal(registered.success, true, registered.message);
      assert.equal(await prisma.animalIdentifier.count({ where: { farmId: testFarmId, identifierType: "EAR_TAG", value: tag } }), 2);
    });

    await run("isolate matching, parentage and history queries to the active farm", async () => {
      const otherFarm = await prisma.farm.create({ data: { name: `Inactive integration farm ${prefix}`, slug: `${prefix}inactive`, isActive: false } });
      inactiveFarmId = otherFarm.id;
      const outside = await prisma.animal.create({ data: { farmId: otherFarm.id, animalCode: `${prefix}CROSS-FARM`, sex: "FEMALE", source: "OTHER" } });
      animalIds.add(outside.id);
      const duplicateCodeInOtherFarm = await preview([importRow(`${prefix}CROSS-FARM`)]);
      assert.equal((await prisma.importBatch.findUnique({ where: { id: duplicateCodeInOtherFarm } }))?.farmId, testFarmId);

      const foreignParent = await preview([importRow(`${prefix}FOREIGN-CHILD`, { dam_animal_code: outside.animalCode })]);
      const detail = await getImportBatch(foreignParent);
      assert.equal(detail.status, "ready");
      assert.match(JSON.stringify(detail.batch.rows[0].validationErrors), /not found/i);
      const foreignBatch = await prisma.importBatch.create({ data: { farmId: otherFarm.id, fileType: "CSV", originalFilename: "other-farm.csv" } });
      batchIds.push(foreignBatch.id);
      const hidden = await getImportBatch(foreignBatch.id);
      assert.equal(hidden.status, "not-found");
      const history = await getImportHistory();
      assert.equal(history.status, "ready");
      if (history.status === "ready") assert.equal(history.batches.some((batch) => batch.id === foreignBatch.id), false);
    });

    await run("mark rows invalid when breed matching is ambiguous", async () => {
      await addBreed(`${prefix}CaseBreed`);
      await addBreed(`${prefix}CASEBREED`);
      const batchId = await preview([importRow(`${prefix}AMBIGUOUS-BREED`, { breed: `${prefix}casebreed` })]);
      const detail = await getImportBatch(batchId);
      assert.equal(detail.status, "ready");
      if (detail.status === "ready") assert.match(JSON.stringify(detail.batch.rows[0].validationErrors), /matches multiple active breeds/i);
    });

    await run("refresh stale preview validation before writing", async () => {
      const code = `${prefix}STALE-PREVIEW`;
      const tag = `${prefix}stale-tag`;
      const batchId = await preview([importRow(code, { identifier_type: "EAR_TAG", identifier_value: tag })]);
      const owner = await addAnimal(`${prefix}STALE-OWNER`);
      await prisma.animalIdentifier.create({ data: { farmId: testFarmId!, animalId: owner.id, identifierType: "EAR_TAG", value: tag } });
      const result = await confirm(batchId);
      assert.equal(result.success, false);
      assert.equal(await prisma.animal.count({ where: { farmId: testFarmId, animalCode: code } }), 0);
      const detail = await getImportBatch(batchId);
      assert.equal(detail.status, "ready");
      if (detail.status === "ready") assert.match(JSON.stringify(detail.batch.rows[0].validationErrors), /already assigned/i);
    });

    await run("roll back animal, identifier, relationship and status writes on injected failure", async () => {
      await installRollbackTrigger();
      const dam = `${prefix}ROLLBACK-DAM`;
      const calf = `${prefix}ROLLBACK-CALF`;
      const batchId = await preview([
        importRow(dam, { sex: "FEMALE", status: "DECEASED", identifier_type: "EAR_TAG", identifier_value: `${prefix}rollback-dam-tag` }),
        importRow(calf, { dam_animal_code: dam, identifier_type: "RFID", identifier_value: `${prefix}rollback-calf-tag` }),
      ]);
      const result = await confirm(batchId);
      assert.equal(result.success, false);
      assert.equal(await prisma.animal.count({ where: { farmId: testFarmId, animalCode: { in: [dam, calf] } } }), 0);
      assert.equal(await prisma.animalIdentifier.count({ where: { farmId: testFarmId, value: { startsWith: `${prefix}rollback-` } } }), 0);
      assert.equal(await prisma.animalRelationship.count({ where: { offspring: { farmId: testFarmId, animalCode: { in: [dam, calf] } } } }), 0);
      assert.equal(await prisma.animalStatusHistory.count({ where: { animal: { farmId: testFarmId, animalCode: { in: [dam, calf] } } } }), 0);
      const batch = await prisma.importBatch.findUnique({ where: { id: batchId }, include: { rows: true } });
      assert.equal(batch?.status, ImportStatus.FAILED);
      assert.ok(batch?.rows.every((row) => row.status === "SKIPPED"));
    });

    console.log(`Passed ${passed} bulk import integration tests.`);
  } finally {
    if (triggerCreated) {
      await prisma.$executeRawUnsafe(`DROP TRIGGER "${triggerName}" ON "import_batches"`);
    }
    if (functionCreated) {
      await prisma.$executeRawUnsafe(`DROP FUNCTION public."${functionName}"()`);
    }
    if (batchIds.length) {
      const importedRows = await prisma.importRow.findMany({
        where: { batchId: { in: batchIds }, batch: { farmId: testFarmId }, animalId: { not: null } },
        select: { animalId: true },
      });
      for (const row of importedRows) if (row.animalId) animalIds.add(row.animalId);
    }
    const ownedAnimalIds = [...animalIds];
    if (ownedAnimalIds.length) {
      await prisma.animalRelationship.deleteMany({ where: { OR: [{ offspringId: { in: ownedAnimalIds } }, { parentId: { in: ownedAnimalIds } }] } });
      await prisma.animal.deleteMany({ where: { id: { in: ownedAnimalIds } } });
    }
    if (batchIds.length) await prisma.importBatch.deleteMany({ where: { id: { in: batchIds } } });
    if (breedIds.length) await prisma.breed.deleteMany({ where: { id: { in: breedIds }, farmId: testFarmId } });
    if (inactiveFarmId) await prisma.farm.delete({ where: { id: inactiveFarmId } });
    await prisma.$disconnect();
  }
}
