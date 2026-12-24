/* Dedicated real-PostgreSQL breed integration test. Never execute without its DB identity guard. */
/* eslint-disable @typescript-eslint/no-require-imports -- This harness is CommonJS. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const crypto = require("node:crypto");

const expectedDatabaseName = "smart_dairy_farm_breed_test";
function databaseIdentity(raw, label) {
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${label} must be a valid PostgreSQL URL.`); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error(`${label} must use PostgreSQL.`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const schema = url.searchParams.get("schema") || "public";
  if (!url.hostname || !database) throw new Error(`${label} must include a host and database name.`);
  return { host: url.hostname.toLowerCase(), port: url.port || "5432", database, schema };
}

// Validate all database identities before importing Prisma or application modules.
const testUrl = process.env.TEST_DATABASE_URL;
const testFarmId = process.env.TEST_FARM_ID;
if (!testUrl) throw new Error("Set TEST_DATABASE_URL to the dedicated breed test database.");
const testIdentity = databaseIdentity(testUrl, "TEST_DATABASE_URL");
if (testIdentity.database !== expectedDatabaseName) throw new Error(`TEST_DATABASE_URL database name must be exactly ${expectedDatabaseName}.`);
for (const variable of ["DATABASE_URL", "MAIN_DATABASE_URL"]) {
  if (process.env[variable] && JSON.stringify(databaseIdentity(process.env[variable], variable)) === JSON.stringify(testIdentity)) {
    throw new Error(`TEST_DATABASE_URL identifies the same database and schema as ${variable}.`);
  }
}
if (!testFarmId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(testFarmId)) {
  throw new Error("Set TEST_FARM_ID to the existing synthetic test farm UUID.");
}

// The app Prisma singleton will only initialize after this point, with the guarded test URL.
process.env.DATABASE_URL = testUrl;
process.env.NODE_ENV = "test";
const root = path.resolve(__dirname, "..");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "server-only") return path.join(root, "node_modules/server-only/empty.js");
  if (request.startsWith("@/")) request = path.join(root, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
Module._extensions[".ts"] = function (module, filename) {
  const ts = require("typescript");
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

let sessionUserId;
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "next-auth/next") return { getServerSession: async () => ({ user: { id: sessionUserId } }) };
  if (request === "next/cache") return { revalidatePath: () => undefined };
  return originalLoad.call(this, request, parent, isMain);
};

const createdUserIds = [];
const createdMembershipIds = [];
const createdBreedIds = [];
const createdAuditIds = [];
const originalStandardStates = new Map();
const modifiedOriginalBreeds = new Map();
const generatedFriesianIds = new Map();
let prisma;
const makeForm = (values) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
};

async function main() {
  const { prisma: client } = require("../backend/db/prisma.ts");
  prisma = client;
  const { addBreed, addStandardDairyBreeds, deactivateBreed, reactivateBreed } = require("../backend/animals/breed-actions.ts");
  const farmRows = await prisma.farm.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, slug: true, isActive: true } });
  assert.equal(farmRows.length, 1, "the test database must contain exactly its existing synthetic farm");
  assert.equal(farmRows[0].id, testFarmId, "the only farm must be TEST_FARM_ID");
  assert.equal(farmRows[0].isActive, true, "the synthetic farm must be active for real farm-context authorization");
  const farm = farmRows[0];
  const activeFarms = await prisma.farm.count({ where: { isActive: true } });
  assert.equal(activeFarms, 1, "the app requires exactly one active farm");

  const expectedNames = ["Friesian", "Ayrshire", "Jersey", "Guernsey", "Crossbreed"];
  const standards = await prisma.breed.findMany({ where: { farmId: farm.id, name: { in: expectedNames, mode: "insensitive" } }, select: { id: true, name: true, description: true, isActive: true } });
  for (const name of expectedNames) {
    const matches = standards.filter((breed) => breed.name.toLocaleLowerCase("en") === name.toLocaleLowerCase("en"));
    assert.equal(matches.length, 1, `preserve exactly one existing ${name} breed before the test`);
    originalStandardStates.set(matches[0].id, { name: matches[0].name, description: matches[0].description, isActive: matches[0].isActive });
  }

  const runId = crypto.randomUUID();
  const ownerId = crypto.randomUUID();
  const operatorId = crypto.randomUUID();
  for (const [id, role, suffix] of [[ownerId, "OWNER", "owner"], [operatorId, "OPERATOR", "operator"]]) {
    await prisma.user.create({ data: { id, fullName: `Breed integration ${suffix}`, email: `breed-test-${runId}-${suffix}@example.invalid`, passwordHash: "integration-test-no-login", isActive: true } });
    createdUserIds.push(id);
    const membership = await prisma.userFarmMembership.create({ data: { userId: id, farmId: farm.id, role, isActive: true }, select: { id: true } });
    createdMembershipIds.push(membership.id);
  }

  const auditBaseline = new Set((await prisma.auditLog.findMany({ where: { farmId: farm.id, actorUserId: ownerId }, select: { id: true } })).map(({ id }) => id));
  const recordNewAudits = async () => {
    const rows = await prisma.auditLog.findMany({ where: { farmId: farm.id, actorUserId: ownerId }, select: { id: true, action: true, entityType: true, entityId: true } });
    for (const row of rows) if (!auditBaseline.has(row.id) && !createdAuditIds.includes(row.id)) createdAuditIds.push(row.id);
    return rows.filter(({ id }) => !auditBaseline.has(id));
  };

  sessionUserId = ownerId;
  const initial = { success: false, message: "" };
  const first = await addStandardDairyBreeds(initial, new FormData());
  assert.equal(first.success, true, first.message);
  const afterFirst = await prisma.breed.findMany({ where: { farmId: farm.id, name: { in: expectedNames, mode: "insensitive" } }, select: { id: true, name: true, isActive: true } });
  assert.equal(afterFirst.length, 5);
  assert.deepEqual(new Set(afterFirst.map(({ name }) => name.toLowerCase())), new Set(expectedNames.map((name) => name.toLowerCase())));
  assert.equal((await recordNewAudits()).length, 0, "existing standard rows are preserved; no breed-creation audit should be added");

  const customName = `Breed test ${runId}`;
  const added = await addBreed(initial, makeForm({ name: customName }));
  assert.equal(added.success, true, added.message);
  const custom = await prisma.breed.findFirst({ where: { farmId: farm.id, name: customName }, select: { id: true, name: true, isActive: true } });
  assert.ok(custom);
  createdBreedIds.push(custom.id);
  const customSnapshot = { id: custom.id, name: custom.name, isActive: custom.isActive };
  let audits = await recordNewAudits();
  assert.ok(audits.some((row) => row.action === "BREED_CREATED" && row.entityType === "Breed" && row.entityId === custom.id));

  // Exercise the real missing-standard branch without deleting an original breed:
  // temporarily move one original name out of the standard set, then let the action
  // create the canonical entry. Cleanup deletes only that created ID and restores the snapshot.
  const friesian = afterFirst.find((breed) => breed.name.toLowerCase() === "friesian");
  assert.ok(friesian);
  const friesianSnapshot = originalStandardStates.get(friesian.id);
  modifiedOriginalBreeds.set(friesian.id, friesianSnapshot);
  const temporaryName = `__breed_it_${runId}_Friesian`;
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`WITH breed_catalogue_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${`breed-catalogue:${farm.id}`}, 0))) SELECT 1::integer AS acquired FROM breed_catalogue_lock`;
    await transaction.breed.update({ where: { id: friesian.id, farmId: farm.id }, data: { name: temporaryName } });
  }, { isolationLevel: "Serializable" });
  let generatedFriesianId;
  try {
    const beforeCreationAudits = (await recordNewAudits()).length;
    const createdMissing = await addStandardDairyBreeds(initial, new FormData());
    assert.equal(createdMissing.success, true, createdMissing.message);
    const canonicalFriesian = await prisma.breed.findMany({ where: { farmId: farm.id, name: { equals: "Friesian", mode: "insensitive" } }, select: { id: true, name: true, isActive: true } });
    assert.equal(canonicalFriesian.length, 1, "the real OWNER action creates the missing standard breed");
    generatedFriesianId = canonicalFriesian[0].id;
    assert.notEqual(generatedFriesianId, friesian.id, "the original breed row remains intact");
    createdBreedIds.push(generatedFriesianId);
    generatedFriesianIds.set(friesian.id, generatedFriesianId);
    audits = await recordNewAudits();
    assert.equal(audits.length, beforeCreationAudits + 1, "missing standard creation writes one audit row");
    assert.ok(audits.some((row) => row.action === "BREED_CREATED" && row.entityType === "Breed" && row.entityId === generatedFriesianId));
  } finally {
    // Keep audit cleanup independent: a failed audit delete must not prevent restoring Friesian.
    if (generatedFriesianId) {
      try {
        await prisma.auditLog.deleteMany({ where: { farmId: farm.id, actorUserId: ownerId, action: "BREED_CREATED", entityType: "Breed", entityId: generatedFriesianId } });
      } catch {
        console.error("Immediate cleanup could not remove the tracked Friesian creation audit; global cleanup will retry.");
      }
    }
    try {
      await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`WITH breed_catalogue_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${`breed-catalogue:${farm.id}`}, 0))) SELECT 1::integer AS acquired FROM breed_catalogue_lock`;
        if (generatedFriesianId) {
          await transaction.breed.deleteMany({ where: { id: generatedFriesianId, farmId: farm.id } });
        }
        await transaction.breed.update({ where: { id: friesian.id, farmId: farm.id }, data: { name: friesianSnapshot.name, description: friesianSnapshot.description, isActive: friesianSnapshot.isActive } });
      }, { isolationLevel: "Serializable" });
      modifiedOriginalBreeds.delete(friesian.id);
      generatedFriesianIds.delete(friesian.id);
    } catch {
      console.error("Immediate cleanup could not restore the original Friesian; global cleanup will retry. Error details were suppressed.");
    }
  }
  assert.deepEqual(await prisma.breed.findUnique({ where: { id: customSnapshot.id }, select: { id: true, name: true, isActive: true } }), customSnapshot, "custom breed ID, name and active status survive missing-standard and repeated initialization");

  const standardToDeactivate = afterFirst.find((breed) => breed.name.toLowerCase() === "jersey");
  assert.ok(standardToDeactivate);
  const wasActive = originalStandardStates.get(standardToDeactivate.id).isActive;
  if (wasActive) {
    modifiedOriginalBreeds.set(standardToDeactivate.id, originalStandardStates.get(standardToDeactivate.id));
    const deactivated = await deactivateBreed(initial, makeForm({ breedId: standardToDeactivate.id }));
    assert.equal(deactivated.success, true, deactivated.message);
    const inactive = await prisma.breed.findFirst({ where: { id: standardToDeactivate.id, farmId: farm.id }, select: { isActive: true } });
    assert.equal(inactive?.isActive, false);
    audits = await recordNewAudits();
    assert.ok(audits.some((row) => row.action === "BREED_DEACTIVATED" && row.entityType === "Breed" && row.entityId === standardToDeactivate.id), "deactivation audit is committed with the state change");
    const beforeRepeatAudits = (await recordNewAudits()).length;
    const repeated = await addStandardDairyBreeds(initial, new FormData());
    assert.equal(repeated.success, true, repeated.message);
    const afterRepeat = await prisma.breed.findMany({ where: { farmId: farm.id, name: { in: expectedNames, mode: "insensitive" } }, select: { id: true, name: true, isActive: true } });
    assert.equal(afterRepeat.length, 5);
    assert.equal(afterRepeat.find((breed) => breed.id === standardToDeactivate.id)?.isActive, false, "initialization must not reactivate an inactive standard breed");
    assert.deepEqual(await prisma.breed.findUnique({ where: { id: custom.id }, select: { id: true, name: true, isActive: true } }), customSnapshot, "custom breed ID, name and active status remain unchanged");
    assert.equal((await recordNewAudits()).length, beforeRepeatAudits, "repeat initialization with no missing entries adds no audit rows");
    const reactivate = await reactivateBreed(initial, makeForm({ breedId: standardToDeactivate.id }));
    assert.equal(reactivate.success, true, reactivate.message);
    assert.equal((await prisma.breed.findUnique({ where: { id: standardToDeactivate.id }, select: { isActive: true } }))?.isActive, true);
    audits = await recordNewAudits();
    assert.ok(audits.some((row) => row.action === "BREED_DEACTIVATED" && row.entityId === standardToDeactivate.id));
    assert.ok(audits.some((row) => row.action === "BREED_REACTIVATED" && row.entityId === standardToDeactivate.id));
    modifiedOriginalBreeds.delete(standardToDeactivate.id);
  } else {
    const repeated = await addStandardDairyBreeds(initial, new FormData());
    assert.equal(repeated.success, true, repeated.message);
    assert.equal((await prisma.breed.findUnique({ where: { id: standardToDeactivate.id }, select: { isActive: true } }))?.isActive, false, "a pre-existing inactive standard remains inactive");
  }

  sessionUserId = operatorId;
  const beforeOperatorAttempt = await prisma.breed.count({ where: { farmId: farm.id } });
  const denied = await addStandardDairyBreeds(initial, new FormData());
  assert.equal(denied.success, false, "OPERATOR direct invocation is rejected");
  assert.equal(await prisma.breed.count({ where: { farmId: farm.id } }), beforeOperatorAttempt, "OPERATOR denial performs no breed writes");
  console.log("Breed PostgreSQL integration tests passed against the explicitly guarded test farm.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Breed integration test failed.");
  process.exitCode = 1;
}).finally(async () => {
  if (!prisma) return;
  const cleanupFailures = [];
  const assertCleanupIdentity = () => {
    if (JSON.stringify(databaseIdentity(process.env.DATABASE_URL, "DATABASE_URL")) !== JSON.stringify(testIdentity)) throw new Error("database identity changed");
  };
  const attemptCleanup = async (label, operation) => {
    try {
      assertCleanupIdentity();
      await operation();
    } catch {
      cleanupFailures.push(label);
    }
  };
  let runAudits = [];
  let createdBreedAuditRows = [];
  if (createdUserIds.length) {
    await attemptCleanup("collect tracked audit IDs", async () => {
      runAudits = await prisma.auditLog.findMany({ where: { farmId: testFarmId, actorUserId: { in: createdUserIds } }, select: { id: true } });
      createdBreedAuditRows = await prisma.auditLog.findMany({ where: { farmId: testFarmId, actorUserId: { in: createdUserIds }, action: "BREED_CREATED", entityType: "Breed", entityId: { not: null } }, select: { entityId: true } });
    });
  }
  const auditCreatedBreedIds = createdBreedAuditRows.map(({ entityId }) => entityId).filter((id) => id && !originalStandardStates.has(id));
  const cleanupBreedIds = [...new Set([...createdBreedIds, ...auditCreatedBreedIds])];
  const friesianGeneratedSet = new Set(generatedFriesianIds.values());
  const otherGeneratedBreedIds = cleanupBreedIds.filter((id) => !friesianGeneratedSet.has(id));
  const auditIds = [...new Set([...createdAuditIds, ...runAudits.map(({ id }) => id)])];

  if (otherGeneratedBreedIds.length) {
    await attemptCleanup("delete tracked test-created breed IDs", () => prisma.breed.deleteMany({ where: { id: { in: otherGeneratedBreedIds }, farmId: testFarmId } }));
  }
  if (auditIds.length) {
    await attemptCleanup("delete tracked synthetic-user audit IDs", () => prisma.auditLog.deleteMany({ where: { id: { in: auditIds }, farmId: testFarmId, actorUserId: { in: createdUserIds } } }));
  }

  // Restore each original independently even when generated-record cleanup failed. Friesian's
  // conflicting generated canonical name is removed and the original restored atomically.
  for (const [breedId, snapshot] of [...modifiedOriginalBreeds]) {
    const generatedId = generatedFriesianIds.get(breedId);
    await attemptCleanup(`restore modified original breed ${breedId}`, async () => {
      await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`WITH breed_catalogue_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(hashtextextended(${`breed-catalogue:${testFarmId}`}, 0))) SELECT 1::integer AS acquired FROM breed_catalogue_lock`;
        if (generatedId) await transaction.breed.deleteMany({ where: { id: generatedId, farmId: testFarmId } });
        await transaction.breed.update({ where: { id: breedId, farmId: testFarmId }, data: { name: snapshot.name, description: snapshot.description, isActive: snapshot.isActive } });
      }, { isolationLevel: "Serializable" });
      modifiedOriginalBreeds.delete(breedId);
      generatedFriesianIds.delete(breedId);
    });
  }
  if (createdMembershipIds.length) {
    await attemptCleanup("delete tracked synthetic memberships", () => prisma.userFarmMembership.deleteMany({ where: { id: { in: createdMembershipIds }, farmId: testFarmId, userId: { in: createdUserIds } } }));
  }
  if (createdUserIds.length) {
    await attemptCleanup("delete tracked synthetic users", () => prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }));
  }
  if (cleanupFailures.length) {
    console.error(`Integration cleanup was incomplete while attempting to ${cleanupFailures.join(", ")}. Error details were suppressed to avoid printing credentials. Inspect only the validated breed test database before rerunning.`);
    process.exitCode = 1;
  }
  await prisma.$disconnect();
});
