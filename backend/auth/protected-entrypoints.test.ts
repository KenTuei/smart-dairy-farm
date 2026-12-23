/* eslint-disable @typescript-eslint/no-require-imports -- Test harness replaces server dependencies before loading the real entry points. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Lightweight Prisma and Request doubles intentionally use loose call argument shapes. */
import assert from "node:assert/strict";
import path from "node:path";
const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };

const farmId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const batchId = "33333333-3333-4333-8333-333333333333";
const foreignAnimalId = "77777777-7777-4777-8777-777777777777";
const foreignBatchId = "88888888-8888-4888-8888-888888888888";
const state: Record<string, any> = { role: "OWNER", userActive: true, membershipActive: true, session: true, calls: [] };
const formValues: Record<string, unknown> = {};
class TestFile {}
class TestKnownRequestError extends Error { code = "P2002"; }

const activeAnimal = {
  id: animalId, farmId, animalCode: "A-1", name: "Test Animal", sex: "FEMALE", dateOfBirth: null,
  dateAcquired: null, source: "OTHER", status: "ACTIVE", color: null, notes: null, breedId: null,
  createdAt: new Date(), updatedAt: new Date(), identifiers: [], photos: [], statusHistory: [],
};
const rawImportRow = Object.fromEntries([
  "animal_code", "animal_name", "sex", "breed", "date_of_birth", "date_acquired", "source", "status",
  "color", "identifier_type", "identifier_value", "dam_animal_code", "sire_animal_code", "notes",
].map((key) => [key, key === "animal_code" ? "B-1" : key === "sex" ? "FEMALE" : ""]));

const transaction = {
  $queryRaw: async () => [{ acquired: 1 }],
  animal: {
    findFirst: async (args: any) => {
      state.calls.push(["transaction.animal.findFirst", args]);
      return args.where?.id === animalId && args.where?.farmId === farmId ? activeAnimal
        : args.where?.id === foreignAnimalId && args.where?.farmId !== farmId ? { ...activeAnimal, id: foreignAnimalId, farmId: "foreign-farm" } : null;
    },
    findMany: async () => [],
    create: async (args: any) => { state.calls.push(["animal.create", args]); return activeAnimal; },
    createMany: async (args: any) => { state.calls.push(["animal.createMany", args]); return { count: args.data.length }; },
    update: async (args: any) => { state.calls.push(["animal.update", args]); return activeAnimal; },
  },
  breed: { findFirst: async () => null, findMany: async () => [] },
  animalIdentifier: { findFirst: async () => null, findMany: async () => [], create: async () => ({}), updateMany: async () => ({ count: 0 }) },
  animalRelationship: { createMany: async () => ({ count: 0 }) },
  animalStatusHistory: { createMany: async () => ({ count: 0 }) },
  importBatch: {
    create: async (args: any) => { state.calls.push(["importBatch.create", args]); return args.data; },
    findFirst: async (args: any) => args.where?.farmId === farmId && (!args.where?.id || args.where.id === batchId) ? {
      id: batchId, farmId, status: "READY", rows: [{ id: "44444444-4444-4444-8444-444444444444", rowNumber: 1, rawData: rawImportRow }],
    } : null,
    findMany: async (args: any) => { state.calls.push(["importBatch.findMany", args]); return []; },
    updateMany: async (args: any) => { state.calls.push(["importBatch.updateMany", args]); return { count: 1 }; },
    update: async (args: any) => { state.calls.push(["importBatch.update", args]); return {}; },
  },
  importRow: { createMany: async (args: any) => { state.calls.push(["importRow.createMany", args]); return { count: args.data.length }; }, updateMany: async () => ({ count: 0 }) },
  $executeRaw: async () => 1,
};
const prisma = {
  $queryRaw: async () => [{ acquired: 1 }],
  userFarmMembership: {
    findUnique: async () => state.membershipPresent === false ? null : ({
      userId: state.userId, farmId, role: state.role, isActive: state.membershipActive,
      user: { id: state.userId, fullName: "JTUEI User", email: "staff@example.test", isActive: state.userActive },
      farm: { id: farmId, name: "JTUEI FARM", isActive: true },
    }),
  },
  animal: {
    findMany: async (args: any) => { state.calls.push(["animal.findMany", args]); return []; },
    create: async (args: any) => { state.calls.push(["animal.create", args]); return activeAnimal; },
    findFirst: async (args: any) => {
      state.calls.push(["animal.findFirst", args]);
      if (args.where?.farmId === farmId && args.where?.id === animalId) return activeAnimal;
      if (args.where?.id === foreignAnimalId && args.where?.farmId !== farmId) return { ...activeAnimal, id: foreignAnimalId, farmId: "foreign-farm" };
      return null;
    },
  },
  breed: { findMany: async (args: any) => { state.calls.push(["breed.findMany", args]); return []; } },
  animalRelationship: { findMany: async () => [] },
  animalLifecycleEvent: { findMany: async (args: any) => { state.calls.push(["animalLifecycleEvent.findMany", args]); return []; } },
  breedingCycle: { findMany: async (args: any) => { state.calls.push(["breedingCycle.findMany", args]); return []; } },
  externalSire: { findMany: async (args: any) => { state.calls.push(["externalSire.findMany", args]); return []; } },
  importBatch: {
    findMany: async (args: any) => { state.calls.push(["history", args]); return []; },
    findFirst: async (args: any) => { state.calls.push(["batch", args]); return args.where?.farmId === farmId && args.where?.id === batchId ? { id: batchId, farmId, rows: [] } : null; },
  },
  animalIdentifier: { findFirst: async () => null },
  $transaction: async (callback: (tx: typeof transaction) => unknown) => callback(transaction),
};

const mockModules: Record<string, unknown> = {
  "@/backend/db/prisma": { prisma },
  "@/backend/farms/farm-context": { getFarmContext: async () => state.farmAvailable === false ? { status: "missing" } : { status: "ready", farm: { id: farmId, name: "JTUEI FARM" } } },
  "@/backend/auth/options": { authOptions: {} },
  "next-auth/next": { getServerSession: async () => state.session ? { user: { id: state.userId } } : null },
  "next/cache": { revalidatePath: () => undefined },
  "@prisma/client": {
    FarmRole: { OWNER: "OWNER", OPERATOR: "OPERATOR" }, ImportStatus: { READY: "READY", IMPORTING: "IMPORTING", COMPLETED: "COMPLETED", FAILED: "FAILED" },
    ImportRowStatus: { INVALID: "INVALID", VALID: "VALID", PENDING: "PENDING", SKIPPED: "SKIPPED", IMPORTED: "IMPORTED" },
    Prisma: {
      TransactionIsolationLevel: { Serializable: "Serializable" },
      PrismaClientKnownRequestError: TestKnownRequestError,
      sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
      join: (values: unknown[]) => values,
    },
  },
  "@/backend/animals/animal-registration-schema": { animalRegistrationSchema: { safeParse: () => ({ success: true, data: { animalCode: "A-1", sex: "FEMALE", source: "OTHER" } }) } },
  "@/backend/animals/identifier-constraint": { isActiveIdentifierUniqueViolation: () => false },
  "@/backend/animals/bulk-import": {
    animalImportColumns: Object.keys(rawImportRow),
    animalCodeKey: (value: string) => value,
    issueData: (issues: unknown[]) => issues,
    parseAnimalImportFile: async () => ({ fileType: "CSV", name: "upload.csv", rows: [] }),
    validateAnimalImportRows: async (_farmId: string, rows: any[]) => rows.length ? [{
      rowNumber: 1, raw: rawImportRow, issues: [], input: { animalCode: "B-1", sex: "FEMALE", source: "OTHER", status: "ACTIVE", breedId: null },
    }] : [],
  },
  "@/backend/animals/template-responses": {
    createCsvAnimalTemplate: () => new Response("csv"), createXlsxAnimalTemplate: async () => new Response("xlsx"),
  },
};

function loadEntryPoint(relativePath: string) {
  const target = path.resolve(__dirname, "../..", relativePath);
  delete require.cache[target];
  const originalLoad = ModuleLoader._load;
  ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request in mockModules) return mockModules[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require(target); } finally { ModuleLoader._load = originalLoad; }
}

export async function runProtectedEntrypointTests() {
  state.userId = "55555555-5555-4555-8555-555555555555";
  (globalThis as any).File = TestFile;
  class MockFormData { get(key: string) { return key in formValues ? formValues[key] : null; } }
  (globalThis as any).FormData = MockFormData;

  const actions = loadEntryPoint("backend/animals/actions.ts");
  const authorization = loadEntryPoint("backend/auth/authorization.ts");
  const queries = loadEntryPoint("backend/animals/queries.ts");
  const bulkActions = loadEntryPoint("backend/animals/bulk-import-actions.ts");
  const bulkQueries = loadEntryPoint("backend/animals/bulk-import-queries.ts");
  const csvRoute = loadEntryPoint("app/animals/templates/csv/route.ts");
  const xlsxRoute = loadEntryPoint("app/animals/templates/xlsx/route.ts");
  const previous = { success: false, message: "", resetKey: 0 };
  const expectedPermissions: Record<string, string[]> = {
    OWNER: ["animals.read", "animals.register", "animals.edit", "animals.lifecycle.manage", "animals.import", "imports.read"],
    OPERATOR: ["animals.read"],
  };
  const breedingPermissions = [
    "breeding.read",
    "breeding.records.create",
    "breeding.records.correct",
    "breeding.records.delete",
    "breeding.externalSires.manage",
  ] as const;

  for (const role of Object.keys(expectedPermissions)) {
    state.role = role;
    state.userActive = true;
    state.membershipActive = true;
    state.session = true;
    state.calls = [];
    const allowed = expectedPermissions[role];
    for (const permission of breedingPermissions) {
      const expected = permission === "breeding.read" || permission === "breeding.records.create" || role === "OWNER";
      assert.equal((await authorization.authorizeFarmPermission(permission)).authorized, expected, `${role} real authorization entrypoint enforces ${permission}`);
    }
    const deletePermission = await authorization.authorizeFarmPermission("operational.records.delete");
    assert.equal(deletePermission.authorized, role === "OWNER", `${role} server-side deletion permission enforced`);
    assert.equal((await authorization.authorizeFarmPermission("operational.records.create")).authorized, true, `${role} can create permitted farm records`);
    assert.equal((await authorization.authorizeFarmPermission("operational.records.edit")).authorized, role === "OWNER", `${role} submitted-record edit permission enforced`);
    assert.equal((await authorization.authorizeFarmPermission("operational.records.correct")).authorized, role === "OWNER", `${role} record correction permission enforced`);
    const membershipPermission = await authorization.authorizeFarmPermission("memberships.manageOperators");
    assert.equal(membershipPermission.authorized, role === "OWNER", `${role} operator-account management permission enforced`);
    assert.equal((await authorization.authorizeFarmPermission("imports.read")).authorized, role === "OWNER", `${role} import-history permission enforced server-side`);
    assert.equal((await authorization.authorizeFarmPermission("farm.configure")).authorized, role === "OWNER", `${role} farm configuration permission enforced`);
    assert.equal((await authorization.authorizeFarmPermission("farm.breeds.manage")).authorized, role === "OWNER", `${role} breed management permission enforced`);
    assert.equal((await authorization.authorizeFarmPermission("animals.lifecycle.manage")).authorized, role === "OWNER", `${role} lifecycle management permission enforced`);
    const registration = await actions.registerAnimal(previous, new MockFormData());
    assert.equal(registration.success, allowed.includes("animals.register"), `${role} registration permission enforced: ${registration.message}`);
    if (registration.success) {
      const created = state.calls.find((call: any[]) => call[0] === "animal.create")[1].data;
      assert.equal(created.farmId, farmId, "registration derives farm from authenticated server context");
    }
    const editing = await actions.updateAnimal(animalId, previous, new MockFormData());
    assert.equal(editing.success, allowed.includes("animals.edit"), `${role} editing permission enforced`);

    const list = await queries.getAnimalsPageData(Promise.resolve({}));
    assert.equal(list.status === "ready", allowed.includes("animals.read"), `${role} list permission enforced`);
    if (list.status === "ready") {
      assert.equal(state.calls.find((call: any[]) => call[0] === "animal.findMany")[1].where.farmId, farmId, "animal list is farm-scoped");
      assert.equal(list.canRegisterAnimals, role === "OWNER", `${role} animal registration UI permission`);
      assert.equal(list.canImportAnimals, role === "OWNER", `${role} animal import UI permission`);
    }
    const profile = await queries.getAnimalProfileData(animalId);
    assert.equal(profile.status === "ready", allowed.includes("animals.read"), `${role} profile permission enforced`);
    if (profile.status === "ready") assert.equal(profile.canEdit, role === "OWNER", `${role} animal profile edit control permission`);

    formValues.submissionId = batchId;
    formValues.file = new TestFile();
    const preview = await bulkActions.previewAnimalImport(previous, new MockFormData());
    assert.equal(preview.success, allowed.includes("animals.import"), `${role} import preview permission enforced`);
    if (preview.success) {
      const batch = state.calls.find((call: any[]) => call[0] === "importBatch.create")[1].data;
      assert.equal(batch.farmId, farmId, "bulk upload derives farm from authenticated context");
      assert.equal(batch.uploadedByUserId, state.userId, "uploader attribution is server-derived");
    }

    formValues.confirmation = "yes";
    const confirmation = await bulkActions.confirmAnimalImport(batchId, { success: false, message: "" }, new MockFormData());
    assert.equal(confirmation.success, allowed.includes("animals.import"), `${role} import confirmation permission enforced`);
    if (confirmation.success) {
      const claim = state.calls.find((call: any[]) => call[0] === "importBatch.updateMany")[1];
      assert.equal(claim.where.farmId, farmId, "confirmation scopes batch to authorized farm");
      assert.equal(claim.data.confirmedByUserId, state.userId, "confirmer attribution is server-derived");
    }

    const history = await bulkQueries.getImportHistory();
    assert.equal(history.status, role === "OWNER" ? "ready" : "forbidden", `${role} direct import-history query enforcement`);
    const detail = await bulkQueries.getImportBatch(batchId);
    assert.equal(detail.status, role === "OWNER" ? "ready" : "not-found", `${role} direct import-detail query enforcement`);

    const csv = await csvRoute.GET();
    const xlsx = await xlsxRoute.GET();
    assert.equal(csv.status, allowed.includes("animals.import") ? 200 : 403, `${role} CSV route permission enforced`);
    assert.equal(xlsx.status, allowed.includes("animals.import") ? 200 : 403, `${role} Excel route permission enforced`);
  }

  state.role = "OPERATOR";
  Object.assign(formValues, { farmId: "attacker-farm", userId: "attacker-user", role: "OWNER" });
  assert.equal((await actions.registerAnimal(previous, new MockFormData())).success, false, "a forged browser owner role cannot register a cow as an operator");
  assert.equal((await authorization.authorizeFarmPermission("operational.records.delete")).authorized, false, "a forged browser owner role cannot grant an operator delete permission");
  assert.equal((await authorization.authorizeFarmPermission("memberships.manageOperators")).authorized, false, "a forged browser owner role cannot grant operator-account management");
  assert.equal((await authorization.authorizeFarmPermission("breeding.read")).authorized, true, "a forged browser owner role does not revoke the operator's database-derived breeding read permission");
  assert.equal((await authorization.authorizeFarmPermission("breeding.records.create")).authorized, true, "a forged browser owner role does not alter the operator's database-derived breeding create permission");
  assert.equal((await authorization.authorizeFarmPermission("breeding.records.correct")).authorized, false, "a forged browser owner role cannot grant an operator breeding correction permission");
  assert.equal((await authorization.authorizeFarmPermission("breeding.records.delete")).authorized, false, "a forged browser owner role cannot grant an operator breeding deletion permission");
  assert.equal((await authorization.authorizeFarmPermission("breeding.externalSires.manage")).authorized, false, "a forged browser owner role cannot grant an operator external-sire management permission");

  state.role = "OWNER";
  state.calls = [];
  Object.assign(formValues, { animalCode: "A-1", sex: "FEMALE" });
  await actions.registerAnimal(previous, new MockFormData());
  const forgedCreated = state.calls.find((call: any[]) => call[0] === "animal.create")[1].data;
  assert.equal(forgedCreated.farmId, farmId, "forged farm id is ignored");
  assert.equal(forgedCreated.userId, undefined, "forged user id is ignored");
  formValues.submissionId = batchId;
  formValues.file = new TestFile();
  const forgedPreview = await bulkActions.previewAnimalImport(previous, new MockFormData());
  assert.equal(forgedPreview.success, true);
  const forgedUploaderBatch = state.calls.filter((call: any[]) => call[0] === "importBatch.create").at(-1)[1].data;
  assert.equal(forgedUploaderBatch.uploadedByUserId, state.userId, "forged uploader id is ignored");

  state.session = false;
  assert.equal((await queries.getAnimalsPageData(Promise.resolve({}))).status, "forbidden", "anonymous list query is denied");
  assert.equal((await actions.registerAnimal(previous, new MockFormData())).success, false, "anonymous registration is denied");
  assert.equal((await actions.updateAnimal(animalId, previous, new MockFormData())).success, false, "anonymous editing is denied");
  assert.notEqual((await queries.getAnimalProfileData(animalId)).status, "ready", "anonymous profile access is denied");
  assert.equal((await bulkActions.previewAnimalImport(previous, new MockFormData())).success, false, "anonymous import preview is denied");
  assert.equal((await bulkActions.confirmAnimalImport(batchId, { success: false, message: "" }, new MockFormData())).success, false, "anonymous import confirmation is denied");
  assert.notEqual((await bulkQueries.getImportHistory()).status, "ready", "anonymous import history is denied");
  assert.notEqual((await bulkQueries.getImportBatch(batchId)).status, "ready", "anonymous import detail is denied");
  assert.equal((await csvRoute.GET()).status, 401, "anonymous CSV template download is denied");
  assert.equal((await xlsxRoute.GET()).status, 401, "anonymous Excel template download is denied");
  for (const permission of breedingPermissions) {
    assert.equal((await authorization.authorizeFarmPermission(permission)).authorized, false, `anonymous access to ${permission} is denied`);
  }
  state.session = true;
  state.userActive = false;
  assert.equal((await queries.getAnimalsPageData(Promise.resolve({}))).status, "forbidden", "inactive user is denied");
  assert.equal((await authorization.authorizeFarmPermission("breeding.read")).authorized, false, "inactive user cannot use breeding authorization entrypoints");
  state.userActive = true;
  state.membershipActive = false;
  assert.equal((await actions.registerAnimal(previous, new MockFormData())).success, false, "inactive membership is denied");
  assert.equal((await authorization.authorizeFarmPermission("breeding.records.create")).authorized, false, "inactive membership cannot use breeding creation authorization entrypoints");

  state.membershipActive = true;
  state.role = "OWNER";
  const crossFarmProfile = await queries.getAnimalProfileData(foreignAnimalId);
  assert.equal(crossFarmProfile.status, "not-found", "cross-farm animal identifier is not disclosed");
  const scopedAnimalQuery = state.calls.filter((call: any[]) => call[0] === "animal.findFirst").at(-1)[1];
  assert.equal(scopedAnimalQuery.where.farmId, farmId, "profile lookup is farm-scoped");
  assert.equal((await actions.updateAnimal(foreignAnimalId, previous, new MockFormData())).success, false, "cross-farm animal edit is denied");
  const scopedEditLookup = state.calls.filter((call: any[]) => call[0] === "transaction.animal.findFirst").at(-1)[1];
  assert.equal(scopedEditLookup.where.farmId, farmId, "edit lookup is farm-scoped");
  const crossFarmBatch = await bulkQueries.getImportBatch(foreignBatchId);
  assert.equal(crossFarmBatch.status, "not-found", "cross-farm import batch is not disclosed");
  assert.equal((await bulkActions.confirmAnimalImport(foreignBatchId, { success: false, message: "" }, new MockFormData())).success, false, "cross-farm import confirmation is denied");
  const scopedBatch = await bulkQueries.getImportBatch(batchId);
  assert.equal(scopedBatch.status, "ready");
  assert.equal(state.calls.filter((call: any[]) => call[0] === "batch").at(-1)[1].where.farmId, farmId, "batch detail is farm-scoped");

  state.membershipActive = false;
  assert.equal((await actions.registerAnimal(previous, new MockFormData())).success, false, "a subsequent call after membership revocation is denied");
}
