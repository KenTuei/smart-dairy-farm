/* eslint-disable @typescript-eslint/no-require-imports -- The local runner installs isolated Prisma and authorization doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Test doubles intentionally model only the Prisma calls used by lifecycle actions. */
import assert from "node:assert/strict";
import path from "node:path";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const moduleExtensions = ModuleLoader as typeof ModuleLoader & { _extensions: Record<string, (module: any, filename: string) => void> };
moduleExtensions._extensions[".tsx"] = function (module: any, filename: string) {
  const output = require("typescript").transpileModule(require("node:fs").readFileSync(filename, "utf8"), {
    compilerOptions: { module: require("typescript").ModuleKind.CommonJS, target: require("typescript").ScriptTarget.ES2022, jsx: require("typescript").JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  (module as NodeModule & { _compile: (source: string, fileName: string) => void })._compile(output, filename);
};
const originalLoad = ModuleLoader._load;
const farmId = "11111111-1111-4111-8111-111111111111";
const otherFarmId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const animalId = "22222222-2222-4222-8222-222222222222";
const foreignAnimalId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const userId = "33333333-3333-4333-8333-333333333333";

type Status = "ACTIVE" | "SOLD" | "DECEASED" | "TRANSFERRED" | "MISSING" | "CULLED";
type TestEvent = Record<string, any> & { id: string; farmId: string; animalId: string; eventType: string; eventDate: Date; createdAt: Date; supersedesEventId: string | null };
const state: {
  role: "OWNER" | "OPERATOR";
  animal: { id: string; farmId: string; status: Status } | null;
  profileAnimal: any;
  profileCycles: any[];
  events: TestEvent[];
  histories: any[];
  reminders: any[];
  plans: any[];
  audits: any[];
  calls: any[];
  revalidatedPaths: string[];
  failAudit: boolean;
  nextId: number;
  txTail: Promise<void>;
} = { role: "OWNER", animal: null, profileAnimal: null, profileCycles: [], events: [], histories: [], reminders: [], plans: [], audits: [], calls: [], revalidatedPaths: [], failAudit: false, nextId: 0, txTail: Promise.resolve() };

const snapshot = () => ({ animal: state.animal ? structuredClone(state.animal) : null, events: structuredClone(state.events), histories: structuredClone(state.histories), reminders: structuredClone(state.reminders), plans: structuredClone(state.plans), audits: structuredClone(state.audits), nextId: state.nextId });
const restore = (value: ReturnType<typeof snapshot>) => {
  state.animal = value.animal;
  state.events = value.events;
  state.histories = value.histories;
  state.reminders = value.reminders;
  state.plans = value.plans;
  state.audits = value.audits;
  state.nextId = value.nextId;
};
const makeId = () => `90000000-0000-4000-8000-${String(++state.nextId).padStart(12, "0")}`;
const transaction = {
  $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = _strings.join("");
    if (query.includes('FROM "preventive_care_reminders"')) {
      state.calls.push(["preventive-reminder-lock", values]);
      return state.reminders.filter((row) => row.farmId === values[0] && row.animalId === values[1] && row.status === "SCHEDULED" && row.deletedAt === null);
    }
    if (query.includes('FROM "preventive_care_plans"')) {
      state.calls.push(["preventive-plan-lock", values]);
      return state.plans.filter((row) => row.farmId === values[0] && row.animalId === values[1] && row.status === "ACTIVE");
    }
    state.calls.push(["animal-lock", values]);
    const animal = state.animal;
    return animal && animal.id === values[0] && animal.farmId === values[1] ? [{ id: animal.id }] : [];
  },
  $executeRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = _strings.join("");
    const table = query.includes('UPDATE "preventive_care_reminders"') ? state.reminders : state.plans;
    const row = table.find((item: any) => item.farmId === values[0] && item.animalId === values[1] && item.id === values[2] && item.status === "SCHEDULED" || item.farmId === values[0] && item.animalId === values[1] && item.id === values[2] && item.status === "ACTIVE");
    if (row) { row.status = query.includes('UPDATE "preventive_care_reminders"') ? "CANCELLED" : "PAUSED"; row.updatedAt = new Date(); return 1; }
    return 0;
  },
  animal: {
    findFirst: async ({ where }: any) => {
      state.calls.push(["animal.findFirst", where]);
      const animal = state.animal;
      return animal && animal.id === where.id && animal.farmId === where.farmId ? { ...animal } : null;
    },
    updateMany: async ({ where, data }: any) => {
      state.calls.push(["animal.updateMany", where, data]);
      const animal = state.animal;
      if (!animal || animal.id !== where.id || animal.farmId !== where.farmId || animal.status !== where.status) return { count: 0 };
      animal.status = data.status;
      return { count: 1 };
    },
  },
  animalLifecycleEvent: {
    findFirst: async ({ where }: any) => state.events.find((event) => event.id === where.id && event.farmId === where.farmId) ?? null,
    findMany: async ({ where }: any) => {
      state.calls.push(["animalLifecycleEvent.findMany", where]);
      return state.events.filter((event) => event.farmId === where.farmId && event.animalId === where.animalId)
        .map((event) => ({ ...event, recordedBy: { fullName: "Owner" } }));
    },
    create: async ({ data }: any) => {
      if (data.supersedesEventId && state.events.some((event) => event.farmId === data.farmId && event.animalId === data.animalId && event.supersedesEventId === data.supersedesEventId)) {
        throw new MockPrismaError("P2002");
      }
      const record = { id: makeId(), createdAt: new Date("2026-01-01T00:00:00.000Z"), supersedesEventId: null, correctionReason: null, ...data };
      state.events.push(record);
      return { id: record.id, createdAt: record.createdAt };
    },
  },
  animalStatusHistory: {
    findFirst: async ({ where }: any) => state.histories.filter((history) => history.farmId === where.farmId && history.animalId === where.animalId && history.lifecycleEventId === where.lifecycleEventId)
      .sort((left, right) => left.changedAt.getTime() - right.changedAt.getTime())[0] ?? null,
    create: async ({ data }: any) => {
      const record = { id: makeId(), changedAt: new Date(), ...data };
      state.histories.push(record);
      return record;
    },
  },
  auditLog: {
    create: async ({ data }: any) => {
      if (state.failAudit) throw new Error("private mocked audit failure");
      state.audits.push(data);
      return data;
    },
  },
};

class MockPrismaError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }
const prisma = {
  ...transaction,
  $transaction: async (callback: (tx: typeof transaction) => Promise<any>, options: any) => {
    assert.equal(options?.isolationLevel, "Serializable", "lifecycle writes are serialized transactionally");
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

function reset(status: Status = "ACTIVE", farm = farmId, id = animalId) {
  state.role = "OWNER";
  state.animal = { id, farmId: farm, status };
  state.profileAnimal = null;
  state.profileCycles = [];
  state.events = [];
  state.histories = [];
  state.reminders = [];
  state.plans = [];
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

const base = (eventType: string, eventDate = "2025-03-10") => ({ animalId, eventType, eventDate });
const eventForm = (eventType: string, eventDate = "2025-03-10", additional: Record<string, string> = {}) => form({ ...base(eventType, eventDate), ...additional });

export async function runLifecycleTests() {
  const validation = load("backend/animals/lifecycle-validation.ts", {});
  const auth = {
    authorizeFarmPermission: async (permission: string) => {
      state.calls.push(["authorize", permission]);
      return state.role === "OWNER" || (state.role === "OPERATOR" && permission === "animals.read") ? {
        authorized: true,
        context: { farm: { id: farmId, name: "JTUEI FARM" }, user: { id: userId, fullName: state.role === "OWNER" ? "Owner" : "Operator", email: "owner@example.test" }, role: state.role },
      } : { authorized: false, reason: "permission-denied" };
    },
  };
  const actions = load("backend/animals/lifecycle-actions.ts", {
    "@/backend/db/prisma": { prisma },
    "@/backend/auth/authorization": auth,
    "next/cache": { revalidatePath: (route: string) => { state.revalidatedPaths.push(route); } },
    "@prisma/client": { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: MockPrismaError } },
  });

  reset("ACTIVE");
  const reminderPlan = { id: "plan-before-lifecycle", farmId, animalId, status: "ACTIVE", updatedAt: new Date() };
  const scheduledReminder = { id: "reminder-before-lifecycle", farmId, animalId, planId: reminderPlan.id, dueDate: new Date("2026-09-01T00:00:00Z"), status: "SCHEDULED", deletedAt: null, updatedAt: new Date() };
  state.plans.push(reminderPlan);
  state.reminders.push(scheduledReminder);
  const lifecycleExit = await actions.createAnimalLifecycleEvent({ success: false, message: "" }, eventForm("MISSING", "2025-08-31"));
  assert.equal(lifecycleExit.success, true);
  assert.equal(scheduledReminder.status, "CANCELLED", "lifecycle exit cancels its scheduled preventive-care occurrence in the lifecycle transaction");
  assert.equal(reminderPlan.status, "PAUSED", "lifecycle exit pauses its preventive-care plan");
  assert.ok(state.audits.some((audit) => audit.action === "PREVENTIVE_CARE_REMINDER_CANCELLED_BY_LIFECYCLE" && audit.actorUserId === userId));
  assert.ok(state.audits.some((audit) => audit.action === "PREVENTIVE_CARE_PLAN_PAUSED_BY_LIFECYCLE" && audit.actorUserId === userId));
  const ordinary = load("backend/animals/actions.ts", {
    "@/backend/db/prisma": { prisma },
    "@/backend/auth/authorization": auth,
    "@/backend/animals/animal-registration-schema": { animalRegistrationSchema: { safeParse: () => ({ success: true, data: {} }) } },
    "@/backend/animals/breed-catalogue-lock": { lockBreedCatalogue: async () => undefined },
    "@/backend/animals/identifier-constraint": { isActiveIdentifierUniqueViolation: () => false },
    "next/cache": { revalidatePath: () => undefined },
    "@prisma/client": { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: MockPrismaError } },
  });
  const profilePrisma = {
    ...prisma,
    animal: {
      ...prisma.animal,
      findFirst: async ({ where }: any) => {
        state.calls.push(["profile-animal.findFirst", where]);
        return state.profileAnimal?.id === where.id && state.profileAnimal?.farmId === where.farmId ? state.profileAnimal : null;
      },
      findMany: async ({ where }: any) => { state.calls.push(["profile-animal.findMany", where]); return []; },
    },
    animalRelationship: { findMany: async ({ where }: any) => { state.calls.push(["animalRelationship.findMany", where]); return []; } },
    breed: { findFirst: async () => null },
    breedingCycle: { findMany: async ({ where }: any) => { state.calls.push(["breedingCycle.findMany", where]); return state.profileCycles; } },
    externalSire: { findMany: async ({ where }: any) => { state.calls.push(["externalSire.findMany", where]); return []; } },
  };
  const queries = load("backend/animals/queries.ts", {
    "@/backend/db/prisma": { prisma: profilePrisma },
    "@/backend/auth/authorization": { ...auth, animalFarmScope: (context: any, id?: string) => ({ farmId: context.farm.id, ...(id ? { id } : {}) }), hasFarmPermission: (role: string, permission: string) => permission === "breeding.records.create" && ["OWNER", "OPERATOR"].includes(role) || role === "OWNER" && ["animals.lifecycle.manage", "animals.edit"].includes(permission) },
  });
  const initial = { success: false, message: "" };

  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("SALE"), salePrice: "10.25" }).data.saleCurrency, "KES", "SALE defaults to KES");
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("SALE"), saleCurrency: "kes" }).success, false, "currency format is uppercase ISO style");
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("SALE"), salePrice: "-1" }).success, false);
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("SALE"), eventDate: "2025-02-30" }).success, false, "invalid date-only values are rejected");
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("DEATH"), saleCurrency: "KES" }).success, false, "event-specific fields cannot be mixed");
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("TRANSFER_OUT"), transferDestination: " " }).success, false);
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("CULLING") }).success, false);
  assert.equal(validation.animalLifecycleEventSchema.safeParse({ ...base("SALE"), farmId, userId }).success, false, "forged trusted IDs are rejected");
  assert.equal(validation.lifecycleEventDateIsNotFuture("2099-01-01"), false);
  assert.equal(validation.lifecycleEventDateIsNotFuture("2020-01-01"), true, "legitimate backdated reporting is accepted");
  assert.equal(validation.lifecycleEventDateIsNotFuture("2026-06-15", new Date("2026-06-14T21:00:00.000Z")), true, "future-date comparison follows the Nairobi calendar day");
  assert.equal(validation.toLifecycleDate("2025-03-10").toISOString(), "2025-03-10T00:00:00.000Z", "date-only values use UTC midnight without browser timezone shifting");

  const allowed: Array<[Status, string, Status]> = [
    ["ACTIVE", "SALE", "SOLD"], ["ACTIVE", "DEATH", "DECEASED"], ["ACTIVE", "TRANSFER_OUT", "TRANSFERRED"],
    ["ACTIVE", "MISSING", "MISSING"], ["ACTIVE", "CULLING", "CULLED"],
    ["MISSING", "MISSING_RECOVERY", "ACTIVE"], ["MISSING", "DEATH", "DECEASED"], ["MISSING", "CULLING", "CULLED"],
  ];
  for (const [current, eventType, expected] of allowed) {
    reset(current);
    const result = await actions.createAnimalLifecycleEvent(initial, eventForm(eventType, "2025-03-10", eventType === "SALE" ? { salePrice: "0" } : eventType === "TRANSFER_OUT" ? { transferDestination: "Nairobi" } : eventType === "CULLING" || eventType === "MISSING_RECOVERY" ? { reason: "Recorded reason" } : {}));
    assert.equal(result.success, true, `${current} -> ${eventType} is permitted`);
    assert.equal(state.animal?.status, expected);
    assert.equal(state.events.length, 1);
    assert.equal(state.histories[0].farmId, farmId);
    assert.equal(state.histories[0].actorUserId, userId);
    assert.equal(state.histories[0].lifecycleEventId, state.events[0].id);
    assert.equal(state.audits[0].actorUserId, userId);
    assert.equal(state.audits[0].farmId, farmId);
    if (eventType !== "SALE") assert.equal(state.events[0].saleCurrency, null, "non-sale writes explicitly store null currency");
    else assert.equal(state.events[0].saleCurrency, "KES");
  }

  for (const eventType of ["SALE", "TRANSFER_OUT"] as const) {
    reset("MISSING");
    const result = await actions.createAnimalLifecycleEvent(initial, eventForm(eventType, "2025-03-10", eventType === "TRANSFER_OUT" ? { transferDestination: "Another farm" } : {}));
    assert.equal(result.success, false, `MISSING -> ${eventType} must first recover`);
  }
  reset("ACTIVE");
  assert.equal((await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING_RECOVERY", "2025-03-10", { reason: "No missing episode" }))).success, false, "ACTIVE -> MISSING_RECOVERY is prohibited");
  for (const status of ["SOLD", "DECEASED", "TRANSFERRED", "CULLED"] as const) {
    reset(status);
    for (const eventType of ["SALE", "DEATH", "TRANSFER_OUT", "MISSING", "CULLING", "MISSING_RECOVERY"]) {
      const additional: Record<string, string> = eventType === "TRANSFER_OUT" ? { transferDestination: "Another farm" }
        : eventType === "CULLING" || eventType === "MISSING_RECOVERY" ? { reason: "Recorded reason" } : {};
      assert.equal((await actions.createAnimalLifecycleEvent(initial, eventForm(eventType, "2025-03-10", additional))).success, false, `${status} is terminal for ${eventType}`);
    }
  }

  reset("ACTIVE");
  const missing = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING"));
  const missingId = missing.eventId;
  const recovered = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING_RECOVERY", "2025-03-11", { reason: "Found and checked" }));
  assert.equal(recovered.success, true);
  assert.equal(state.events.length, 2, "recovery appends and preserves the original missing event");
  assert.equal(state.events[0].id, missingId);
  assert.equal(state.events[0].eventType, "MISSING");
  assert.equal(state.histories[1].previousStatus, "MISSING");

  reset("ACTIVE");
  const concurrentCreates = await Promise.all([
    actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-03-10")),
    actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-03-10")),
  ]);
  assert.equal(concurrentCreates.filter((result: LifecycleState) => result.success).length, 1, "animal row lock serializes competing lifecycle events");
  assert.equal(state.events.length, 1);

  reset("ACTIVE");
  const datedMissing = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  const outOfOrder = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING_RECOVERY", "2025-04-09", { reason: "Recorded after" }));
  assert.equal(outOfOrder.success, false, "lifecycle events cannot violate the existing event chronology");
  assert.equal(state.events.length, 1);
  assert.equal(state.animal?.status, "MISSING");
  assert.ok(datedMissing.eventId);

  reset("ACTIVE", otherFarmId, foreignAnimalId);
  assert.equal((await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING"))).success, false, "foreign-farm animal cannot be lifecycle-managed");
  assert.ok(state.calls.some((call) => call[0] === "animal-lock" && call[1][1] === farmId), "row lock is constrained to the authenticated farm");

  reset("ACTIVE");
  state.role = "OPERATOR";
  assert.equal((await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING"))).success, false, "OPERATOR cannot create lifecycle records");
  assert.equal((await actions.correctAnimalLifecycleEvent(initial, form({ eventId: "44444444-4444-4444-8444-444444444444", eventType: "DEATH", eventDate: "2025-03-10", correctionReason: "No access" }))).success, false, "OPERATOR cannot correct lifecycle records");
  assert.equal(state.events.length, 0);
  reset("ACTIVE");
  assert.equal((await actions.createAnimalLifecycleEvent(initial, eventForm("TRANSFER_OUT"))).success, false, "required destination is validated");

  reset("ACTIVE");
  const first = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  assert.ok(state.revalidatedPaths.includes(`/animals/${animalId}`), "successful lifecycle action revalidates the animal profile route");
  const original = structuredClone(state.events[0]);
  const missingReason = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: first.eventId, eventType: "DEATH", eventDate: "2025-04-11" }));
  assert.equal(missingReason.success, false, "correction reason is required");
  const correction = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: first.eventId, eventType: "DEATH", eventDate: "2025-04-11", deathCause: "Injury", correctionReason: "Original report was incorrect" }));
  assert.equal(correction.success, true);
  assert.ok(state.revalidatedPaths.includes(`/animals/${animalId}`), "successful correction revalidates the animal profile route");
  assert.equal(state.events.length, 2, "correction appends a new event version");
  assert.deepEqual(state.events[0], original, "original lifecycle event remains unchanged");
  assert.equal(state.events[1].supersedesEventId, first.eventId);
  assert.equal(state.events[1].correctionReason, "Original report was incorrect");
  assert.equal(state.animal?.status, "DECEASED");
  assert.equal(state.audits.at(-1).action, "ANIMAL_LIFECYCLE_EVENT_CORRECTED");
  assert.deepEqual(state.audits.at(-1).details.previous, state.audits[0].details.event);
  assert.equal(state.audits.at(-1).details.corrected.eventType, "DEATH");
  const duplicate = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: first.eventId, eventType: "MISSING", eventDate: "2025-04-10", correctionReason: "Try again" }));
  assert.equal(duplicate.success, false, "superseded event cannot receive a duplicate correction");
  const forgedChain = form({ eventId: first.eventId, eventType: "DEATH", eventDate: "2025-04-10", correctionReason: "Forged chain", supersedesEventId: first.eventId });
  assert.equal((await actions.correctAnimalLifecycleEvent(initial, forgedChain)).success, false, "clients cannot choose correction links or create self/cyclic references");

  reset("ACTIVE");
  const earlier = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING_RECOVERY", "2025-04-11", { reason: "Recovered" }));
  const historicalCorrection = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: earlier.eventId, eventType: "DEATH", eventDate: "2025-04-10", correctionReason: "Correct old event" }));
  assert.equal(historicalCorrection.success, false, "earlier lifecycle events cannot be corrected after a later event");

  reset("ACTIVE");
  const correctionRaceBase = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  const raceInput = form({ eventId: correctionRaceBase.eventId, eventType: "DEATH", eventDate: "2025-04-11", correctionReason: "Correction" });
  const raceResults = await Promise.all([
    actions.correctAnimalLifecycleEvent(initial, raceInput),
    actions.correctAnimalLifecycleEvent(initial, raceInput),
  ]);
  assert.equal(raceResults.filter((result: LifecycleState) => result.success).length, 1, "only one concurrent correction wins");
  assert.equal(state.events.length, 2, "concurrent correction does not create duplicate versions");

  reset("ACTIVE");
  const auditFailureSource = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  state.failAudit = true;
  const correctionRollback = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: auditFailureSource.eventId, eventType: "DEATH", eventDate: "2025-04-10", correctionReason: "Corrected" }));
  assert.equal(correctionRollback.success, false);
  assert.equal(state.events.length, 1, "failed correction audit rolls back the appended version");
  assert.equal(state.animal?.status, "MISSING", "failed correction audit rolls back status changes");
  assert.equal(state.histories.length, 1, "failed correction audit rolls back status history");

  reset("ACTIVE");
  state.failAudit = true;
  const rolledBack = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING"));
  assert.equal(rolledBack.success, false);
  assert.equal(state.events.length, 0);
  assert.equal(state.animal?.status, "ACTIVE");
  assert.equal(state.histories.length, 0, "audit failure rolls back the entire lifecycle transaction");

  reset("ACTIVE");
  const forged = eventForm("MISSING");
  forged.set("farmId", otherFarmId);
  forged.set("userId", "other-user");
  assert.equal((await actions.createAnimalLifecycleEvent(initial, forged)).success, false, "browser-supplied farm/user values are rejected");
  const future = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2099-01-01"));
  assert.equal(future.success, false, "future completed-event dates are rejected by the action");
  assert.equal(state.events.length, 0);

  reset("ACTIVE");
  const previousState = { success: false, message: "", resetKey: 0 };
  const registration = new FormData();
  registration.set("status", "SOLD");
  assert.equal((await ordinary.registerAnimal(previousState, registration)).success, false, "ordinary registration cannot submit lifecycle status");
  assert.equal((await ordinary.updateAnimal(animalId, previousState, registration)).success, false, "ordinary editing cannot submit lifecycle status");
  assert.equal(state.animal?.status, "ACTIVE");

  reset("ACTIVE");
  const lifecycleSource = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  await actions.correctAnimalLifecycleEvent(initial, form({ eventId: lifecycleSource.eventId, eventType: "DEATH", eventDate: "2025-04-10", deathCause: "Injury", correctionReason: "Original event type was wrong" }));
  state.profileAnimal = {
    id: animalId, farmId, animalCode: "JT-001", name: "Daisy", sex: "FEMALE", dateOfBirth: null, dateAcquired: null,
    source: "PURCHASED", status: "DECEASED", color: null, notes: null, breedId: null, createdAt: new Date(), updatedAt: new Date(),
    identifiers: [{ id: "identifier-1", identifierType: "EAR_TAG", value: "TAG-001", isPrimary: true, validFrom: new Date("2025-01-01T00:00:00Z"), validTo: null }],
    photos: [{ id: "photo-1", imageUrl: `/api/animals/${animalId}/photo/jpeg`, caption: "Side view", isPrimary: true }],
    statusHistory: [{ id: "status-1", previousStatus: "MISSING", newStatus: "DECEASED", reason: "Correction: Original event type was wrong", changedAt: new Date(), actor: { fullName: "Owner" }, lifecycleEventId: state.events[1].id }],
  };
  const ownerProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(ownerProfile.status, "ready");
  if (ownerProfile.status === "ready") {
    assert.equal(ownerProfile.canManageLifecycle, true, "OWNER profile receives lifecycle controls from server-side role policy");
    assert.equal(ownerProfile.canRecordHeat, false, "inactive animals do not receive heat recording controls");
    assert.deepEqual(ownerProfile.breedingCycles, []);
    assert.equal(ownerProfile.lifecycleEvents.length, 1, "a corrected event is represented once, not as two real-world events");
    assert.equal(ownerProfile.lifecycleEvents[0].eventType, "DEATH");
    assert.equal(ownerProfile.lifecycleEvents[0].corrected, true);
    assert.equal(ownerProfile.lifecycleEvents[0].correctionHistory.length, 2);
    assert.equal(ownerProfile.lifecycleEvents[0].correctionHistory[0].eventType, "MISSING");
    assert.equal(ownerProfile.lifecycleEvents[0].correctionHistory[1].correctionReason, "Original event type was wrong");
    assert.equal(ownerProfile.lifecycleEvents[0].recordedByName, "Owner");
    assert.equal(ownerProfile.animal.statusHistory[0].actor.fullName, "Owner", "existing status history retains the recording actor");
    assert.equal(ownerProfile.animal.identifiers[0].value, "TAG-001", "existing identifier history remains in profile data");
    assert.equal(ownerProfile.animal.photos[0].caption, "Side view", "existing profile photo data remains available");
    assert.equal(ownerProfile.hasImportedLifecycleStatus, false);
  }
  assert.ok(state.calls.some((call) => call[0] === "animalLifecycleEvent.findMany" && call[1].farmId === farmId && call[1].animalId === animalId), "profile lifecycle events are farm and animal scoped");
  assert.ok(state.calls.some((call) => call[0] === "breedingCycle.findMany" && call[1].farmId === farmId && call[1].animalId === animalId), "profile breeding cycles are farm and animal scoped");

  const externalSireCatalogue = await queries.getExternalSireManagementData();
  assert.equal(externalSireCatalogue.status, "ready", "OWNER can read the external sire catalogue");
  if (externalSireCatalogue.status === "ready") assert.deepEqual(externalSireCatalogue.externalSires, []);
  assert.ok(state.calls.some((call) => call[0] === "externalSire.findMany" && call[1].farmId === farmId), "external sire catalogue is farm-scoped");

  state.profileAnimal.status = "ACTIVE";
  const activeOwnerProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(activeOwnerProfile.status, "ready");
  if (activeOwnerProfile.status === "ready") assert.equal(activeOwnerProfile.canRecordHeat, true, "OWNER can record heat for an active female animal");

  state.profileCycles = [{
    id: "cycle-1",
    status: "OPEN",
    services: [{ id: "service-1" }],
    pregnancyChecks: [{ id: "check-1", outcome: "PREGNANT" }],
    calvingRecord: null,
  }];
  const ownerPregnancyProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(ownerPregnancyProfile.status, "ready");
  if (ownerPregnancyProfile.status === "ready") {
    assert.equal(ownerPregnancyProfile.canRecordPregnancyCheck, true);
    assert.equal(ownerPregnancyProfile.breedingCycles[0].pregnancyChecks[0].outcome, "PREGNANT");
  }
  state.profileCycles[0].status = "PREGNANT";
  const ownerCalvingProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(ownerCalvingProfile.status, "ready");
  if (ownerCalvingProfile.status === "ready") assert.equal(ownerCalvingProfile.canRecordCalving, true, "OWNER can record calving for a confirmed current pregnancy");

  state.role = "OPERATOR";
  const operatorProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(operatorProfile.status, "ready");
  assert.equal((await queries.getExternalSireManagementData()).status, "forbidden", "OPERATOR cannot access external sire management");
  if (operatorProfile.status === "ready") {
    assert.equal(operatorProfile.canManageLifecycle, false, "OPERATOR receives lifecycle history without management controls");
    assert.equal(operatorProfile.canRecordHeat, false, "heat recording is unavailable while the cycle is pregnant");
    assert.equal(operatorProfile.canRecordPregnancyCheck, true, "OPERATOR receives pregnancy-check controls from server-side breeding permission");
    assert.equal(operatorProfile.canRecordCalving, true, "OPERATOR receives calving controls from server-side breeding permission");
  }
  state.profileCycles[0].calvingRecord = { id: "calving-1" };
  const calvedProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(calvedProfile.status, "ready");
  if (calvedProfile.status === "ready") assert.equal(calvedProfile.canRecordPregnancyCheck, false, "cycles with a calving record cannot receive new pregnancy checks");

  reset("SOLD");
  state.profileAnimal = {
    id: animalId, farmId, animalCode: "JT-002", name: null, sex: "FEMALE", dateOfBirth: null, dateAcquired: null,
    source: "PURCHASED", status: "SOLD", color: null, notes: null, breedId: null, createdAt: new Date(), updatedAt: new Date(),
    identifiers: [], photos: [], statusHistory: [],
  };
  const importedProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(importedProfile.status, "ready");
  if (importedProfile.status === "ready") {
    assert.equal(importedProfile.hasImportedLifecycleStatus, true, "inactive status without structured events is identified as imported");
    assert.equal(importedProfile.lifecycleEvents.length, 0, "no lifecycle details are invented for an imported status");
    assert.equal(importedProfile.canRecordHeat, false, "inactive animals cannot receive breeding records");
  }

  const React = require("react");
  let renderStates: any[] = [];
  let renderStateIndex = 0;
  const staticReact = { ...React, useActionState: () => [renderStates[renderStateIndex++] ?? initial, "mock-action", false] };
  const lifecycleProfileUi = load("frontend/animals/components/animal-lifecycle-profile.tsx", {
    react: staticReact,
    "next/navigation": { useRouter: () => ({ refresh: () => undefined }) },
    "@/backend/animals/lifecycle-actions": {
      createAnimalLifecycleEvent: async () => initial,
      correctAnimalLifecycleEvent: async () => initial,
    },
  });
  const render = (canManage: boolean, events: any[], status: string, imported: boolean, states: any[] = [], animalStatus: Status = "ACTIVE") => {
    renderStates = states;
    renderStateIndex = 0;
    return require("react-dom/server").renderToStaticMarkup(React.createElement(lifecycleProfileUi.AnimalLifecycleProfile, {
      animalId, animalCode: "JT-001", currentStatus: status, status: animalStatus, defaultDate: "2026-06-15", events, canManage, hasImportedStatus: imported,
    }));
  };
  const ownerMarkup = render(true, ownerProfile.status === "ready" ? ownerProfile.lifecycleEvents : [], "Deceased", false);
  assert.match(ownerMarkup, /Record lifecycle event/, "OWNER sees the lifecycle creation form");
  assert.match(ownerMarkup, /Correct latest event/, "OWNER sees the latest-event correction form");
  assert.match(ownerMarkup, /Sale/);
  assert.match(ownerMarkup, /Death/);
  assert.match(ownerMarkup, /Permanent transfer out/);
  assert.match(ownerMarkup, /Missing animal/);
  assert.match(ownerMarkup, /Culling/);
  const createSelector = (markup: string) => markup.match(/<select data-testid="create-event-type"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? "";
  assert.doesNotMatch(createSelector(ownerMarkup), /Missing-animal recovery/, "ACTIVE animal cannot select missing recovery for a new event");
  assert.match(ownerMarkup, /<select data-testid="correct-event-type"[^>]*>[\s\S]*Missing-animal recovery/, "correction choices remain governed by backend transition validation");
  assert.match(ownerMarkup, /Inspect correction history/);
  const missingOwnerMarkup = render(true, ownerProfile.status === "ready" ? ownerProfile.lifecycleEvents : [], "Missing", false, [], "MISSING");
  assert.match(createSelector(missingOwnerMarkup), /Missing-animal recovery/, "MISSING animal can select recovery");
  for (const [animalStatus, label] of [["ACTIVE", "Active"], ["DECEASED", "Deceased"], ["SOLD", "Sold"], ["TRANSFERRED", "Transferred"], ["CULLED", "Culled"]] as const) {
    const markup = render(true, ownerProfile.status === "ready" ? ownerProfile.lifecycleEvents : [], label, false, [], animalStatus);
    assert.doesNotMatch(createSelector(markup), /Missing-animal recovery/, `${animalStatus} animal cannot select recovery`);
    assert.match(markup, /Record lifecycle event/, `${animalStatus} OWNER retains lifecycle creation controls`);
    assert.match(markup, /Correct latest event/, `${animalStatus} OWNER retains the correction control when an effective event exists`);
  }
  const operatorMarkup = render(false, ownerProfile.status === "ready" ? ownerProfile.lifecycleEvents : [], "Deceased", false, [], "DECEASED");
  assert.doesNotMatch(operatorMarkup, /Record lifecycle event/, "OPERATOR does not see creation controls");
  assert.doesNotMatch(operatorMarkup, /Correct latest event/, "OPERATOR does not see correction controls");
  assert.match(operatorMarkup, /read-only/);
  const importedMarkup = render(false, [], "Sold", true, [], "SOLD");
  assert.match(importedMarkup, /This animal&apos;s current status was imported|This animal&#x27;s current status was imported|This animal's current status was imported/);
  const feedbackMarkup = render(true, ownerProfile.status === "ready" ? ownerProfile.lifecycleEvents : [], "Active", false, [
    { success: false, message: "Check the lifecycle event fields and try again.", fieldErrors: { eventDate: ["Enter today or an earlier date."] } },
    { success: true, message: "Lifecycle event correction recorded. The original event remains in history.", eventId: "event-result" },
  ], "ACTIVE");
  assert.match(feedbackMarkup, /eventDate: Enter today or an earlier date/);
  assert.match(feedbackMarkup, /role="alert"/);
  assert.match(feedbackMarkup, /Lifecycle event correction recorded/);

  reset("ACTIVE");
  const chainSource = await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  const chainFirst = await actions.correctAnimalLifecycleEvent(initial, form({ eventId: chainSource.eventId, eventType: "DEATH", eventDate: "2025-04-10", deathCause: "Cause A", correctionReason: "First correction" }));
  await actions.correctAnimalLifecycleEvent(initial, form({ eventId: chainFirst.eventId!, eventType: "DEATH", eventDate: "2025-04-10", deathCause: "Cause B", correctionReason: "Second correction" }));
  state.profileAnimal = {
    id: animalId, farmId, animalCode: "JT-003", name: null, sex: "FEMALE", dateOfBirth: null, dateAcquired: null,
    source: "PURCHASED", status: "DECEASED", color: null, notes: null, breedId: null, createdAt: new Date(), updatedAt: new Date(),
    identifiers: [], photos: [], statusHistory: [],
  };
  const chainProfile = await queries.getAnimalProfileData(animalId);
  assert.equal(chainProfile.status, "ready");
  if (chainProfile.status === "ready") {
    assert.equal(chainProfile.lifecycleEvents.length, 1, "successive corrections still produce one effective main-timeline event");
    assert.equal(chainProfile.lifecycleEvents[0].salePrice, null);
    assert.equal(chainProfile.lifecycleEvents[0].eventType, "DEATH");
    assert.equal(chainProfile.lifecycleEvents[0].correctionHistory.length, 3, "the complete correction chain remains inspectable");
    assert.deepEqual(chainProfile.lifecycleEvents[0].correctionHistory.map((version: any) => version.correctionReason), [null, "First correction", "Second correction"]);
    assert.equal(chainProfile.lifecycleEvents[0].correctionHistory[2].deathCause, "Cause B");
  }

  reset("ACTIVE");
  await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING", "2025-04-10"));
  await actions.createAnimalLifecycleEvent(initial, eventForm("MISSING_RECOVERY", "2025-04-10", { reason: "Found same day" }));
  state.profileAnimal = {
    id: animalId, farmId, animalCode: "JT-004", name: null, sex: "FEMALE", dateOfBirth: null, dateAcquired: null,
    source: "PURCHASED", status: "ACTIVE", color: null, notes: null, breedId: null, createdAt: new Date(), updatedAt: new Date(),
    identifiers: [], photos: [], statusHistory: [],
  };
  const sameDateFirstRead = await queries.getAnimalProfileData(animalId);
  const sameDateSecondRead = await queries.getAnimalProfileData(animalId);
  if (sameDateFirstRead.status === "ready" && sameDateSecondRead.status === "ready") {
    assert.deepEqual(sameDateFirstRead.lifecycleEvents.map((event: any) => event.eventType), ["MISSING", "MISSING_RECOVERY"]);
    assert.deepEqual(sameDateSecondRead.lifecycleEvents.map((event: any) => event.id), sameDateFirstRead.lifecycleEvents.map((event: any) => event.id), "equal event dates have stable ID tie-break ordering");
  } else assert.fail("same-date profile projection should be available");
}

type LifecycleState = { success: boolean; message: string };
