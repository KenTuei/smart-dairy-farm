/* eslint-disable @typescript-eslint/no-require-imports -- The isolated test harness replaces server modules before loading entry points. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Small Prisma doubles use loose argument types intentionally. */
import assert from "node:assert/strict";
import path from "node:path";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const farmId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const inactiveBreedId = "33333333-3333-4333-8333-333333333333";
const state: { role: "OWNER" | "OPERATOR"; breeds: any[]; animals: any[]; audits: any[]; createdAnimals: any[]; calls: any[]; lockKeys: string[]; nextId: number } = {
  role: "OWNER", breeds: [], animals: [], audits: [], createdAnimals: [], calls: [], lockKeys: [], nextId: 0,
};

const sameName = (left: string, right: string) => left.toLocaleLowerCase("en") === right.toLocaleLowerCase("en");
const nextBreedId = () => `00000000-0000-4000-8000-${String(++state.nextId).padStart(12, "0")}`;
const breedDelegate = {
  findMany: async ({ where }: any) => {
    state.calls.push(["breed.findMany", where]);
    return state.breeds.filter((breed) => breed.farmId === where.farmId && (!where.name?.in || where.name.in.some((name: string) => sameName(name, breed.name))))
      .sort((left, right) => left.name.localeCompare(right.name));
  },
  findFirst: async ({ where }: any) => {
    state.calls.push(["breed.findFirst", where]);
    return state.breeds.find((breed) => breed.farmId === where.farmId && (!where.id || (typeof where.id === "string" ? breed.id === where.id : where.id.not ? breed.id !== where.id.not : true)) && (!where.name || sameName(breed.name, where.name.equals)) && (where.isActive === undefined || breed.isActive === where.isActive)) ?? null;
  },
  create: async ({ data }: any) => {
    const breed = { id: nextBreedId(), createdAt: new Date(), isActive: true, ...data };
    state.breeds.push(breed);
    state.calls.push(["breed.create", data]);
    return { id: breed.id };
  },
  createMany: async ({ data }: any) => {
    for (const item of data) {
      if (!state.breeds.some((breed) => breed.farmId === item.farmId && sameName(breed.name, item.name))) {
        state.breeds.push({ id: nextBreedId(), createdAt: new Date(), isActive: true, ...item });
      }
    }
    return { count: data.length };
  },
  update: async ({ where, data }: any) => {
    const breed = state.breeds.find((item) => item.id === where.id && item.farmId === where.farmId);
    if (breed) Object.assign(breed, data);
    state.calls.push(["breed.update", where, data]);
    return breed;
  },
};

const transaction = {
  $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => { state.lockKeys.push(String(values[0])); return [{ acquired: 1 }]; },
  breed: breedDelegate,
  auditLog: { create: async ({ data }: any) => { state.audits.push(data); return data; } },
  animalIdentifier: {
    findFirst: async () => null,
    findMany: async () => [],
    updateMany: async () => ({ count: 0 }),
    create: async () => ({}),
  },
  animal: {
    findFirst: async ({ where }: any) => {
      state.calls.push(["animal.findFirst", where]);
      return state.animals.find((animal) => animal.farmId === where.farmId && (!where.id || (typeof where.id === "string" ? animal.id === where.id : where.id.not ? animal.id !== where.id.not : true)) && (!where.animalCode || animal.animalCode === where.animalCode)) ?? null;
    },
    create: async ({ data }: any) => {
      const animal = { id: `animal-${state.createdAnimals.length + 1}`, ...data };
      state.createdAnimals.push(animal);
      return { id: animal.id };
    },
    update: async ({ where, data }: any) => {
      const animal = state.animals.find((item) => item.id === where.id && item.farmId === where.farmId);
      if (animal) Object.assign(animal, data);
      state.calls.push(["animal.update", where, data]);
      return animal;
    },
  },
};
const prisma = {
  breed: breedDelegate,
  animal: { findMany: async () => state.animals },
  $transaction: async (callback: (tx: typeof transaction) => unknown) => callback(transaction),
};
const makeForm = (values: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
};

function load(relativePath: string, mockModules: Record<string, unknown>) {
  const target = path.resolve(__dirname, "../..", relativePath);
  delete require.cache[target];
  const originalLoad = ModuleLoader._load;
  ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request in mockModules) return mockModules[request];
    if (request === "server-only") return {};
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require(target); } finally { ModuleLoader._load = originalLoad; }
}

export async function runBreedManagementTests() {
  state.role = "OWNER";
  state.breeds = [];
  state.animals = [];
  state.audits = [];
  state.createdAnimals = [];
  state.calls = [];
  state.lockKeys = [];
  state.nextId = 0;

  const authorization = {
    authorizeFarmPermission: async () => state.role === "OWNER"
      ? { authorized: true, context: { farm: { id: farmId, name: "JTUEI FARM" }, user: { id: userId, fullName: "Owner", email: "owner@example.test" }, role: state.role } }
      : { authorized: false, reason: "permission-denied" },
    hasFarmPermission: (role: string, permission: string) => role === "OWNER" && permission === "animals.register",
    animalFarmScope: (_context: unknown, animalId?: string) => ({ farmId, ...(animalId ? { id: animalId } : {}) }),
    authorizationFailureMessage: () => "Forbidden",
  };
  const mockModules = {
    "@/backend/db/prisma": { prisma },
    "@/backend/auth/authorization": authorization,
    "next/cache": { revalidatePath: () => undefined },
    "@prisma/client": { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: class extends Error { code = "P2002"; } } },
  };
  const actions = load("backend/animals/breed-actions.ts", mockModules);
  const animals = load("backend/animals/actions.ts", mockModules);
  const queries = load("backend/animals/queries.ts", mockModules);
  const initial = { success: false, message: "", resetKey: 0 };

  const emptyFarm = await queries.getAnimalsPageData(Promise.resolve({}));
  assert.equal(emptyFarm.status, "ready");
  if (emptyFarm.status === "ready") assert.deepEqual(emptyFarm.breeds, [], "empty farms query the catalogue independently of animals");

  const defaults = await actions.addStandardDairyBreeds(initial, new FormData());
  assert.equal(defaults.success, true);
  assert.deepEqual(state.breeds.map((breed) => breed.name), ["Friesian", "Ayrshire", "Jersey", "Guernsey", "Crossbreed"]);
  assert.equal(state.audits.length, 5, "each default breed creation is audited");
  assert.ok(state.audits.every((entry) => entry.farmId === farmId && entry.actorUserId === userId && entry.entityType === "Breed"), "breed audit entries use authenticated farm and actor context");
  const ownerCatalogue = await queries.getBreedManagementData();
  assert.equal(ownerCatalogue.status, "ready", "OWNER can view the farm catalogue");
  if (ownerCatalogue.status === "ready") assert.equal(ownerCatalogue.breeds.length, 5);
  const alreadyActive = await actions.reactivateBreed(initial, makeForm({ breedId: state.breeds[0].id }));
  assert.equal(alreadyActive.success, true);
  assert.match(alreadyActive.message, /already active/i);
  const emptyFarmWithDefaults = await queries.getAnimalsPageData(Promise.resolve({}));
  assert.equal(emptyFarmWithDefaults.status, "ready");
  if (emptyFarmWithDefaults.status === "ready") assert.equal(emptyFarmWithDefaults.breeds.length, 5, "an empty farm receives its full active catalogue in registration options");
  await actions.addStandardDairyBreeds(initial, new FormData());
  assert.equal(state.breeds.length, 5, "repeating default setup does not create duplicates");

  const created = await actions.addBreed(initial, makeForm({ name: "Holstein" }));
  assert.equal(created.success, true, "OWNER can add a breed");
  const duplicate = await actions.addBreed(initial, makeForm({ name: "HOLSTEIN" }));
  assert.equal(duplicate.success, false, "case-insensitive duplicate names are rejected");
  assert.equal(state.breeds.filter((breed) => sameName(breed.name, "Holstein")).length, 1);
  const customBeforeInitialization = state.breeds.find((breed) => breed.name === "Holstein");
  const jersey = state.breeds.find((breed) => breed.name === "Jersey");
  assert.ok(jersey);
  await actions.deactivateBreed(initial, makeForm({ breedId: jersey.id }));
  await actions.addStandardDairyBreeds(initial, new FormData());
  assert.equal(state.breeds.find((breed) => breed.id === jersey.id)?.isActive, false, "initializing missing defaults never reactivates a deactivated standard breed");
  assert.equal(state.breeds.find((breed) => breed.id === customBeforeInitialization?.id)?.name, "Holstein", "custom breeds remain unchanged during initialization");

  state.animals = [{ id: "animal-old", farmId, animalCode: "OLD-1", name: null, sex: "FEMALE", dateOfBirth: null, status: "SOLD", breedId: inactiveBreedId, identifiers: [] }];
  state.breeds.push({ id: inactiveBreedId, farmId, name: "Historic Breed", isActive: true, createdAt: new Date() });
  const deactivated = await actions.deactivateBreed(initial, makeForm({ breedId: inactiveBreedId }));
  assert.equal(deactivated.success, true, "OWNER can deactivate a breed");
  assert.equal(state.breeds.find((breed) => breed.id === inactiveBreedId)?.isActive, false);
  assert.equal(state.animals[0].breedId, inactiveBreedId, "deactivation preserves existing animal references");
  const caseVariantDuplicateId = "44444444-4444-4444-8444-444444444444";
  state.breeds.push({ id: caseVariantDuplicateId, farmId, name: "HISTORIC BREED", isActive: true, createdAt: new Date() });
  const duplicateReactivation = await actions.reactivateBreed(initial, makeForm({ breedId: inactiveBreedId }));
  assert.equal(duplicateReactivation.success, false, "reactivation rejects a case-insensitive active duplicate");
  state.breeds.find((breed) => breed.id === caseVariantDuplicateId)!.isActive = false;
  const reactivated = await actions.reactivateBreed(initial, makeForm({ breedId: inactiveBreedId }));
  assert.equal(reactivated.success, true, "OWNER can reactivate an inactive breed");
  assert.equal(state.breeds.find((breed) => breed.id === inactiveBreedId)?.isActive, true, reactivated.message);
  assert.ok(state.audits.some((entry) => entry.action === "BREED_REACTIVATED" && entry.entityId === inactiveBreedId && entry.farmId === farmId && entry.actorUserId === userId));
  const unchangedReactivation = await actions.reactivateBreed(initial, makeForm({ breedId: inactiveBreedId }));
  assert.equal(unchangedReactivation.success, true);
  assert.match(unchangedReactivation.message, /already active/i);
  await actions.deactivateBreed(initial, makeForm({ breedId: inactiveBreedId }));
  const page = await queries.getAnimalsPageData(Promise.resolve({}));
  assert.equal(page.status, "ready");
  if (page.status === "ready") {
    assert.equal(page.breeds.some((breed: any) => breed.id === inactiveBreedId), false, "inactive breeds are not offered for new animals");
    assert.equal(page.animals[0].breed.name, "Historic Breed", "existing animals retain their historical breed label");
    assert.deepEqual(page.breeds.map((breed: any) => breed.name), ["Ayrshire", "Crossbreed", "Friesian", "Guernsey", "Holstein"]);
  }

  const inactiveForm = new FormData();
  inactiveForm.set("animalCode", "NEW-1");
  inactiveForm.set("sex", "FEMALE");
  inactiveForm.set("source", "OTHER");
  inactiveForm.set("breedId", inactiveBreedId);
  const deniedBreed = await animals.registerAnimal(initial, inactiveForm);
  assert.equal(deniedBreed.success, false, "inactive breeds cannot be selected for new animal registrations");
  assert.equal(state.createdAnimals.length, 0);

  const animalId = "55555555-5555-4555-8555-555555555555";
  state.animals = [{ id: animalId, farmId, animalCode: "OLD-1", name: null, sex: "FEMALE", dateOfBirth: null, dateAcquired: null, source: "OTHER", status: "SOLD", breedId: inactiveBreedId, color: null, notes: null }];
  const editForm = (breedId: string) => makeForm({ animalCode: "OLD-1", sex: "FEMALE", source: "OTHER", breedId });
  const lockStart = state.lockKeys.length;
  const retainedInactiveBreed = await animals.updateAnimal(animalId, initial, editForm(inactiveBreedId));
  assert.equal(retainedInactiveBreed.success, true, "an animal may retain its current inactive breed");
  const otherInactiveId = "66666666-6666-4666-8666-666666666666";
  state.breeds.push({ id: otherInactiveId, farmId, name: "Another Historic Breed", isActive: false, createdAt: new Date() });
  const reassignedInactiveBreed = await animals.updateAnimal(animalId, initial, editForm(otherInactiveId));
  assert.equal(reassignedInactiveBreed.success, false, "an animal cannot be reassigned to another inactive breed");
  assert.deepEqual(state.lockKeys.slice(lockStart), [`breed-catalogue:${farmId}`, `breed-catalogue:${farmId}`], "edits that validate a submitted breed acquire the same per-farm lock used by registration and imports");

  state.role = "OPERATOR";
  assert.equal((await queries.getBreedManagementData()).status, "forbidden", "OPERATOR cannot view the management page data");
  assert.equal((await actions.addBreed(initial, makeForm({ name: "Operator Breed" }))).success, false, "OPERATOR cannot add breeds");
  assert.equal((await actions.addStandardDairyBreeds(initial, new FormData())).success, false, "OPERATOR cannot initialize breeds");
  assert.equal((await actions.deactivateBreed(initial, makeForm({ breedId: inactiveBreedId }))).success, false, "OPERATOR cannot deactivate breeds");
  assert.equal((await actions.reactivateBreed(initial, makeForm({ breedId: inactiveBreedId }))).success, false, "OPERATOR cannot reactivate breeds");
  assert.equal(state.breeds.length, 9, "unauthorized catalogue actions perform no writes");
}
