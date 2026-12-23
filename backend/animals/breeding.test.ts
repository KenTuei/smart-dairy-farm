/* eslint-disable @typescript-eslint/no-require-imports -- The local runner installs isolated Prisma and authorization doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Test doubles intentionally model only the Prisma calls used by breeding actions. */
import assert from "node:assert/strict";
import path from "node:path";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any; _extensions: Record<string, (module: any, filename: string) => void> };
const originalLoad = ModuleLoader._load;
ModuleLoader._extensions[".tsx"] = function (module: any, filename: string) {
  const output = require("typescript").transpileModule(require("node:fs").readFileSync(filename, "utf8"), {
    compilerOptions: { module: require("typescript").ModuleKind.CommonJS, target: require("typescript").ScriptTarget.ES2022, jsx: require("typescript").JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  (module as NodeModule & { _compile: (source: string, fileName: string) => void })._compile(output, filename);
};

const farmId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const foreignAnimalId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "33333333-3333-4333-8333-333333333333";
const state: {
  role: string;
  animal: { id: string; farmId: string; sex: string; status: string } | null;
  farmBulls: any[];
  externalSires: any[];
  cycles: any[];
  records: any[];
  services: any[];
  audits: any[];
  calls: any[];
  revalidatedPaths: string[];
  failAudit: boolean;
  nextId: number;
  txTail: Promise<void>;
} = { role: "OWNER", animal: null, farmBulls: [], externalSires: [], cycles: [], records: [], services: [], audits: [], calls: [], revalidatedPaths: [], failAudit: false, nextId: 0, txTail: Promise.resolve() };

const snapshot = () => ({
  cycles: structuredClone(state.cycles),
  records: structuredClone(state.records),
  services: structuredClone(state.services),
  audits: structuredClone(state.audits),
  nextId: state.nextId,
});
const restore = (value: ReturnType<typeof snapshot>) => {
  state.cycles = value.cycles;
  state.records = value.records;
  state.services = value.services;
  state.audits = value.audits;
  state.nextId = value.nextId;
};
const makeId = () => `90000000-0000-4000-8000-${String(++state.nextId).padStart(12, "0")}`;

const transaction = {
  $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
    state.calls.push(["animal-lock", values]);
    return state.animal && state.animal.id === values[0] && state.animal.farmId === values[1] ? [{ ...state.animal }] : [];
  },
  breedingCycle: {
    findFirst: async ({ where }: any) => state.cycles.find((cycle) =>
      cycle.farmId === where.farmId && cycle.animalId === where.animalId && cycle.deletedAt === null && where.status.in.includes(cycle.status),
    ) ?? null,
    create: async ({ data }: any) => {
      const cycle = { id: makeId(), deletedAt: null, closedAt: null, ...data };
      state.cycles.push(cycle);
      return { id: cycle.id };
    },
  },
  heatRecord: {
    create: async ({ data }: any) => {
      const record = { id: makeId(), ...data };
      state.records.push(record);
      return { id: record.id };
    },
  },
  animal: {
    findFirst: async ({ where }: any) => state.farmBulls.find((bull) =>
      bull.id === where.id && bull.farmId === where.farmId && bull.sex === where.sex && bull.status === where.status,
    ) ?? null,
  },
  externalSire: {
    findFirst: async ({ where }: any) => state.externalSires.find((sire) =>
      sire.id === where.id && sire.farmId === where.farmId && sire.isActive === where.isActive,
    ) ?? null,
  },
  breedingService: {
    create: async ({ data }: any) => {
      const service = { id: makeId(), ...data };
      state.services.push(service);
      return { id: service.id };
    },
  },
  auditLog: {
    create: async ({ data }: any) => {
      if (state.failAudit) throw new Error("mock audit failure");
      state.audits.push(data);
      return data;
    },
  },
};

class MockPrismaError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }
const prisma = {
  $transaction: async (callback: (tx: typeof transaction) => Promise<any>, options: any) => {
    assert.equal(options?.isolationLevel, "Serializable");
    let release!: () => void;
    const previous = state.txTail;
    state.txTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const before = snapshot();
    try { return await callback(transaction); }
    catch (error) { restore(before); throw error; }
    finally { release(); }
  },
};

function load(relativePath: string, mocks: Record<string, unknown>) {
  const target = path.resolve(__dirname, "../..", relativePath);
  delete require.cache[target];
  ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
    if (request in mocks) return mocks[request];
    if (request === "server-only") return {};
    return originalLoad.call(this, request, parent, isMain, options);
  };
  try { return require(target); } finally { ModuleLoader._load = originalLoad; }
}

function reset(animal: { id?: string; farmId?: string; sex?: string; status?: string } = {}) {
  state.role = "OWNER";
  state.animal = { id: animal.id ?? animalId, farmId: animal.farmId ?? farmId, sex: animal.sex ?? "FEMALE", status: animal.status ?? "ACTIVE" };
  state.farmBulls = [];
  state.externalSires = [];
  state.cycles = [];
  state.records = [];
  state.services = [];
  state.audits = [];
  state.calls = [];
  state.revalidatedPaths = [];
  state.failAudit = false;
  state.nextId = 0;
  state.txTail = Promise.resolve();
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const initial = { success: false, message: "" };
const validHeat = (overrides: Record<string, string> = {}) => form({
  animalId,
  observedAt: "2025-03-10T09:30:00+03:00",
  observations: "Standing to be mounted",
  notes: "",
  ...overrides,
});
const validService = (overrides: Record<string, string> = {}) => form({
  animalId,
  serviceAt: "2025-03-10T10:30:00+03:00",
  method: "AI",
  sireIdentityState: "KNOWN",
  farmBullAnimalId: "",
  externalSireId: "44444444-4444-4444-8444-444444444444",
  semenBatch: "BATCH-01",
  providerName: "Farm Vet",
  technicianName: "Technician",
  notes: "",
  ...overrides,
});

export async function runBreedingTests() {
  const validation = load("backend/animals/breeding-validation.ts", {});
  const actions = load("backend/animals/breeding-actions.ts", {
    "@/backend/db/prisma": { prisma },
    "@/backend/auth/authorization": {
      authorizeFarmPermission: async (permission: string) => {
        state.calls.push(["authorize", permission]);
        return ["OWNER", "OPERATOR"].includes(state.role)
          ? { authorized: true, context: { farm: { id: farmId }, user: { id: userId }, role: state.role } }
          : { authorized: false, reason: "permission-denied" };
      },
    },
    "next/cache": { revalidatePath: (route: string) => { state.revalidatedPaths.push(route); } },
    "@prisma/client": {
      Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: MockPrismaError },
    },
  });

  assert.equal(validation.heatRecordSchema.safeParse({ animalId, observedAt: "2025-03-10T09:30:00+03:00", observations: "Observed standing heat" }).success, true);
  assert.equal(validation.heatRecordSchema.safeParse({ animalId, observedAt: "2025-03-10T09:30", observations: "Observed standing heat" }).success, false, "timestamp must include an explicit timezone");
  assert.equal(validation.heatRecordSchema.safeParse({ animalId, observedAt: "2025-03-10T09:30:00+03:00", observations: " " }).success, false, "observations are required");
  assert.equal(validation.breedingServiceSchema.safeParse({ animalId, serviceAt: "2025-03-10T09:30:00+03:00", method: "AI", sireIdentityState: "KNOWN", externalSireId: "44444444-4444-4444-8444-444444444444" }).success, true);
  assert.equal(validation.breedingServiceSchema.safeParse({ animalId, serviceAt: "2025-03-10T09:30:00+03:00", method: "AI", sireIdentityState: "KNOWN" }).success, false, "known sire requires a source");
  assert.equal(validation.breedingServiceSchema.safeParse({ animalId, serviceAt: "2025-03-10T09:30:00+03:00", method: "AI", sireIdentityState: "KNOWN", farmBullAnimalId: "55555555-5555-4555-8555-555555555555" }).success, false, "AI cannot use a registered farm bull");
  assert.equal(validation.breedingServiceSchema.safeParse({ animalId, serviceAt: "2025-03-10T09:30:00+03:00", method: "NATURAL_MATING", sireIdentityState: "UNKNOWN", farmBullAnimalId: "55555555-5555-4555-8555-555555555555" }).success, false, "unknown sire must not submit a sire source");
  assert.equal(validation.getNairobiDateTimeLocal(new Date("2025-03-10T09:30:00.000Z")), "2025-03-10T12:30", "form defaults use Africa/Nairobi time");
  assert.equal(validation.getNairobiCalendarDate(new Date("2025-03-10T21:30:00.000Z")), "2025-03-11", "cycle dates use the Africa/Nairobi calendar day");
  assert.equal(validation.toBreedingDate("2025-03-10").toISOString(), "2025-03-10T00:00:00.000Z");
  assert.equal(validation.timestampIsNotFuture("2099-01-01T10:00:00Z"), false);

  reset();
  const first = await actions.createHeatRecord(initial, validHeat());
  assert.equal(first.success, true, first.message);
  assert.equal(state.cycles.length, 1, "first heat observation opens a cycle automatically");
  assert.equal(state.cycles[0].startedOn.toISOString(), "2025-03-10T00:00:00.000Z");
  assert.equal(state.cycles[0].status, "OPEN");
  assert.equal(state.records.length, 1);
  assert.equal(state.records[0].breedingCycleId, state.cycles[0].id);
  assert.equal(state.records[0].observedAt.toISOString(), "2025-03-10T06:30:00.000Z");
  assert.equal(state.records[0].recordedByUserId, userId);
  assert.equal(state.audits[0].action, "BREEDING_HEAT_RECORD_CREATED");
  assert.equal(state.audits[0].actorUserId, userId);
  assert.equal(state.audits[0].details.cycleOpened, true);
  assert.ok(state.revalidatedPaths.includes(`/animals/${animalId}`));

  const actionForm = validHeat({ observedAt: "2025-03-12T08:00:00+03:00", observations: "Restlessness" });
  actionForm.set("$ACTION_ID_test", "server-action");
  const second = await actions.createHeatRecord(initial, actionForm);
  assert.equal(second.success, true);
  assert.equal(state.cycles.length, 1, "a heat observation reuses the animal's open cycle");
  assert.equal(state.records.length, 2);
  assert.equal(state.records[1].breedingCycleId, state.cycles[0].id);
  assert.equal(state.audits[1].details.cycleOpened, false);

  state.externalSires.push({ id: "44444444-4444-4444-8444-444444444444", farmId, isActive: true, sireType: "AI_SEMEN" });
  const service = await actions.createBreedingService(initial, validService());
  assert.equal(service.success, true, service.message);
  assert.equal(state.services.length, 1);
  assert.equal(state.services[0].breedingCycleId, state.cycles[0].id);
  assert.equal(state.services[0].method, "AI");
  assert.equal(state.services[0].sireIdentityState, "KNOWN");
  assert.equal(state.services[0].externalSireId, "44444444-4444-4444-8444-444444444444");
  assert.equal(state.services[0].semenBatch, "BATCH-01");
  assert.equal(state.services[0].recordedByUserId, userId);
  assert.equal(state.audits.at(-1).action, "BREEDING_SERVICE_CREATED");
  assert.equal(state.audits.at(-1).details.method, "AI");
  assert.ok(state.revalidatedPaths.includes(`/animals/${animalId}`));
  assert.equal((await actions.createBreedingService(initial, validService({ serviceAt: "2099-01-01T10:00:00+03:00" }))).success, false, "future services are rejected");
  assert.equal(state.services.length, 1, "future service is not persisted");
  assert.equal((await actions.createBreedingService(initial, validService({ serviceAt: "2025-03-09T10:00:00+03:00" }))).success, false, "service cannot predate its cycle");
  assert.equal(state.services.length, 1);

  const unknownService = await actions.createBreedingService(initial, validService({
    method: "NATURAL_MATING",
    sireIdentityState: "UNKNOWN",
    externalSireId: "",
    semenBatch: "",
  }));
  assert.equal(unknownService.success, true, "unknown sire can be explicitly recorded without an assumed source");
  assert.equal(state.services[1].sireIdentityState, "UNKNOWN");
  assert.equal(state.services[1].externalSireId, null);

  reset();
  state.cycles.push({ id: "open-cycle", farmId, animalId, status: "OPEN", startedOn: new Date("2025-03-01T00:00:00.000Z"), deletedAt: null });
  state.farmBulls.push({ id: "55555555-5555-4555-8555-555555555555", farmId, sex: "MALE", status: "ACTIVE" });
  const naturalService = await actions.createBreedingService(initial, validService({
    method: "NATURAL_MATING",
    farmBullAnimalId: "55555555-5555-4555-8555-555555555555",
    externalSireId: "",
    semenBatch: "",
  }));
  assert.equal(naturalService.success, true, naturalService.message);
  assert.equal(state.services[0].farmBullAnimalId, "55555555-5555-4555-8555-555555555555");
  assert.equal(state.services[0].externalSireId, null);

  reset();
  state.cycles.push({ id: "open-cycle", farmId, animalId, status: "OPEN", startedOn: new Date("2025-03-01T00:00:00.000Z"), deletedAt: null });
  state.externalSires.push({ id: "44444444-4444-4444-8444-444444444444", farmId, isActive: true, sireType: "NATURAL_BULL" });
  assert.equal((await actions.createBreedingService(initial, validService({ method: "AI" }))).success, false, "external natural bulls cannot be selected for AI");

  reset();
  assert.equal((await actions.createBreedingService(initial, validService())).success, false, "a service requires an open breeding cycle");
  reset();
  state.cycles.push({ id: "pregnant-cycle", farmId, animalId, status: "PREGNANT", startedOn: new Date("2025-03-01T00:00:00.000Z"), deletedAt: null });
  assert.equal((await actions.createBreedingService(initial, validService())).success, false, "services cannot be added to pregnant cycles");

  const future = await actions.createHeatRecord(initial, validHeat({ observedAt: "2099-01-01T10:00:00+03:00" }));
  assert.equal(future.success, false);
  assert.equal(state.records.length, 0, "future heat entries do not persist");
  const missingObservation = await actions.createHeatRecord(initial, validHeat({ observations: " " }));
  assert.equal(missingObservation.success, false);
  const forged = await actions.createHeatRecord(initial, validHeat({ farmId: "foreign-farm" }));
  assert.equal(forged.success, false, "client-supplied farm data is rejected");

  reset();
  state.cycles.push({ id: "cycle-1", farmId, animalId, status: "OPEN", startedOn: new Date("2025-03-11T00:00:00.000Z"), deletedAt: null });
  const beforeCycle = await actions.createHeatRecord(initial, validHeat());
  assert.equal(beforeCycle.success, false, "heat observations cannot predate the open cycle");
  assert.equal(state.records.length, 0);

  reset();
  state.cycles.push({ id: "pregnant-cycle", farmId, animalId, status: "PREGNANT", startedOn: new Date("2025-03-01T00:00:00.000Z"), deletedAt: null });
  const pregnant = await actions.createHeatRecord(initial, validHeat());
  assert.equal(pregnant.success, false, "a pregnant cycle cannot receive a heat observation");
  assert.equal(state.records.length, 0);

  reset({ sex: "MALE" });
  assert.equal((await actions.createHeatRecord(initial, validHeat())).success, false, "male animals cannot receive heat observations");
  reset({ status: "SOLD" });
  assert.equal((await actions.createHeatRecord(initial, validHeat())).success, false, "inactive animals cannot receive breeding records");
  reset({ id: foreignAnimalId, farmId: "foreign-farm" });
  assert.equal((await actions.createHeatRecord(initial, validHeat())).success, false, "cross-farm animal ids are not accessible");

  reset();
  state.role = "OPERATOR";
  assert.equal((await actions.createHeatRecord(initial, validHeat())).success, true, "operators have the granted breeding-create permission");
  state.externalSires.push({ id: "44444444-4444-4444-8444-444444444444", farmId, isActive: true, sireType: "AI_SEMEN" });
  assert.equal((await actions.createBreedingService(initial, validService())).success, true, "operators can record breeding services");
  reset();
  state.role = "VIEWER";
  assert.equal((await actions.createHeatRecord(initial, validHeat())).success, false, "roles without breeding-create permission are denied");
  assert.equal((await actions.createBreedingService(initial, validService())).success, false, "roles without breeding-create permission cannot record services");

  reset();
  const concurrent = await Promise.all([
    actions.createHeatRecord(initial, validHeat()),
    actions.createHeatRecord(initial, validHeat({ observedAt: "2025-03-10T10:30:00+03:00" })),
  ]);
  assert.equal(concurrent.filter((result: any) => result.success).length, 2, "serialized concurrent entries both attach to the open cycle");
  assert.equal(state.cycles.length, 1, "concurrent first observations cannot open duplicate cycles");
  assert.equal(state.records.length, 2);

  reset();
  state.failAudit = true;
  const rollback = await actions.createHeatRecord(initial, validHeat());
  assert.equal(rollback.success, false);
  assert.equal(state.cycles.length, 0, "audit failure rolls back the newly opened cycle");
  assert.equal(state.records.length, 0, "audit failure rolls back the heat observation");

  const React = require("react");
  const component = load("frontend/animals/components/animal-breeding-profile.tsx", {
    react: { ...React, useActionState: () => [initial, "mock-action", false] },
    "next/navigation": { useRouter: () => ({ refresh: () => undefined }) },
    "@/backend/animals/breeding-actions": { createHeatRecord: async () => initial, createBreedingService: async () => initial },
  });
  const render = (sex = "FEMALE", canRecordHeat = true, cycles: any[] = []) => require("react-dom/server").renderToStaticMarkup(
    React.createElement(component.AnimalBreedingProfile, {
      animalId, animalCode: "JT-001", sex, animalStatus: "ACTIVE", defaultDateTime: "2026-06-15T12:00", cycles, canRecordHeat,
      farmBulls: [], externalSires: [], canRecordService: cycles.some((cycle) => cycle.status === "OPEN"),
    }),
  );
  const femaleMarkup = render();
  assert.match(femaleMarkup, /Breeding cycles and heat observations/);
  assert.match(femaleMarkup, /Record heat observation/);
  assert.match(femaleMarkup, /saving this observation will open one/);
  assert.doesNotMatch(femaleMarkup, /Record breeding service/, "services are unavailable until a cycle is open");
  const openCycleMarkup = render("FEMALE", true, [{ id: "open", startedOn: new Date("2025-03-01T00:00:00.000Z"), status: "OPEN", closedAt: null, closureReason: null, heatRecords: [], services: [] }]);
  assert.match(openCycleMarkup, /Record breeding service/);
  assert.match(openCycleMarkup, /Sire identity/);
  assert.match(openCycleMarkup, /AI semen sire/);
  assert.match(render("MALE"), /recorded for female animals/);
  assert.doesNotMatch(render("MALE"), /Record heat observation/);
  assert.match(render("FEMALE", false, [{ id: "pregnant", startedOn: new Date("2025-03-01T00:00:00.000Z"), status: "PREGNANT", closedAt: null, closureReason: null, heatRecords: [], services: [] }]), /current pregnancy must be resolved/);
}
