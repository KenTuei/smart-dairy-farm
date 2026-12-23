/* eslint-disable @typescript-eslint/no-require-imports -- Tests load the server action behind isolated dependency doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Module loader doubles use dynamic request signatures. */
import assert from "node:assert/strict";
import {
  feedingEntrySchema,
  getNairobiFeedingTime,
} from "@/backend/feeding/validation";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any; _resolveFilename: (...args: any[]) => any };
const path = require("node:path") as typeof import("node:path");
const originalLoad = ModuleLoader._load;
const originalResolve = ModuleLoader._resolveFilename;
const projectRoot = path.resolve(__dirname, "..", "..");
const farmId = "11111111-1111-4111-8111-111111111111";
const foreignFarmId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const animalId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const state = {
  authorized: true,
  role: "OWNER" as "OWNER" | "OPERATOR",
  animalAvailable: true,
  failFeedingQuery: false,
  transactionCalls: 0,
  animalLookups: [] as { id: string; farmId: string; status: string }[],
  createdRecord: null as Record<string, unknown> | null,
  feedingRecords: [] as Record<string, any>[],
  audits: [] as Record<string, unknown>[],
  revalidated: [] as string[],
  queryArgs: [] as { model: string; args: Record<string, any> }[],
};

class MockDecimal {
  constructor(private readonly value: string) {}
  toString() { return this.value; }
}

class MockPrismaError extends Error {
  constructor(readonly code: string) { super(code); }
}

const prisma = {
  animal: {
    findMany: async (args: Record<string, any>) => {
      state.queryArgs.push({ model: "animal.findMany", args });
      return [{ id: animalId, animalCode: "JF-001", name: "Kijani" }];
    },
  },
  feedingRecord: {
    findMany: async (args: Record<string, any>) => {
      state.queryArgs.push({ model: "feedingRecord.findMany", args });
      if (state.failFeedingQuery) throw new Error("test database query failure");
      return [{
        id: "55555555-5555-4555-8555-555555555555",
        feedingTime: "07:30",
        feedName: "Napier grass",
        quantity: new MockDecimal("12.500"),
        unit: "kg",
        notes: null,
        animal: { id: animalId, animalCode: "JF-001", name: "Kijani", sex: "FEMALE", status: "ACTIVE" },
        recordedBy: { fullName: "Farm Owner" },
      }];
    },
  },
  $transaction: async (operation: (transaction: unknown) => unknown) => {
    state.transactionCalls++;
    const transaction = {
      animal: {
        findFirst: async ({ where }: { where: { id: string; farmId: string; status: string } }) => {
          state.animalLookups.push(where);
          if (!state.animalAvailable || where.farmId !== farmId || (where.status === "ACTIVE" && state.role !== "OWNER")) return null;
          return { id: where.id, animalCode: where.id === animalId ? "JF-001" : "JF-002" };
        },
      },
      feedingRecord: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const created = {
            id: "44444444-4444-4444-8444-444444444444",
            ...data,
            createdAt: new Date("2026-04-10T07:30:00.000Z"),
            deletedAt: null,
            deletedByUserId: null,
          };
          state.createdRecord = created;
          state.feedingRecords.push(created);
          return { id: created.id };
        },
        findFirst: async ({ where }: { where: { id: string; farmId: string; deletedAt: null } }) => {
          const record = state.feedingRecords.find((item) =>
            item.id === where.id && item.farmId === where.farmId && item.deletedAt === null);
          return record ? { ...record } : null;
        },
        update: async ({ where, data }: { where: { id: string; farmId: string; deletedAt: null }; data: Record<string, unknown> }) => {
          const record = state.feedingRecords.find((item) =>
            item.id === where.id && item.farmId === where.farmId && item.deletedAt === null);
          if (!record) throw new MockPrismaError("P2025");
          Object.assign(record, data);
          return { ...record };
        },
      },
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          state.audits.push(data);
          return {};
        },
      },
    };
    return operation(transaction);
  },
};

ModuleLoader._resolveFilename = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "@/backend/auth/authorization") {
    return {
      authorizeFarmPermission: async (permission: string) => state.authorized
        && (permission === "operational.records.create" || permission === "farm.records.read" || state.role === "OWNER")
        ? { authorized: true, context: { farm: { id: farmId, name: "Test farm" }, user: { id: userId } } }
        : { authorized: false, reason: "permission-denied" },
      hasFarmPermission: (role: string, permission: string) => role === "OWNER"
        || (role === "OPERATOR" && ["farm.records.read", "operational.records.create"].includes(permission)),
    };
  }
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "next/cache") return { revalidatePath: (route: string) => state.revalidated.push(route) };
  if (request === "@prisma/client") {
    return { Prisma: { Decimal: MockDecimal, PrismaClientKnownRequestError: MockPrismaError, TransactionIsolationLevel: { Serializable: "Serializable" } } };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { createFeedingRecord } = require("./actions") as typeof import("./actions");
const { correctFeedingRecord, softDeleteFeedingRecord } = require("./actions") as typeof import("./actions");
const { getDailyFeedingData } = require("./queries") as typeof import("./queries");

function reset() {
  state.authorized = true;
  state.role = "OWNER";
  state.animalAvailable = true;
  state.failFeedingQuery = false;
  state.transactionCalls = 0;
  state.animalLookups = [];
  state.createdRecord = null;
  state.feedingRecords = [];
  state.audits = [];
  state.revalidated = [];
  state.queryArgs = [];
}

function validFormData(overrides: Record<string, string> = {}): FormData {
  const values = {
    animalId,
    feedingDate: "2026-04-10",
    feedingTime: "07:30",
    feedName: "Napier grass",
    quantity: "12.500",
    unit: "kg",
    notes: "Freshly cut",
    ...overrides,
  };
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) formData.set(key, value);
  return formData;
}

export async function runFeedingTests() {
  const validEntry = feedingEntrySchema.safeParse({
    animalId,
    feedingDate: "2026-04-10",
    feedingTime: "07:30",
    feedName: "  Napier grass  ",
    quantity: "12.500",
    unit: " kg ",
    notes: "  Freshly cut  ",
  });
  assert.equal(validEntry.success, true);
  if (validEntry.success) {
    assert.equal(validEntry.data.feedName, "Napier grass");
    assert.equal(validEntry.data.unit, "kg");
    assert.equal(validEntry.data.notes, "Freshly cut");
  }
  assert.equal(feedingEntrySchema.safeParse({ animalId, feedingDate: "2026-04-10", feedingTime: "25:90", feedName: "Hay", quantity: "0", unit: "kg", notes: "" }).success, false);
  assert.equal(feedingEntrySchema.safeParse({ animalId, feedingDate: "not-a-date", feedingTime: "07:30", feedName: "Hay", quantity: "1.1234", unit: "kg", notes: "" }).success, false);
  assert.equal(getNairobiFeedingTime(new Date("2026-04-10T04:30:00.000Z")), "07:30");

  reset();
  const created = await createFeedingRecord({ success: false, message: "" }, validFormData());
  assert.deepEqual(created, { success: true, message: "Feeding record saved successfully." });
  assert.deepEqual(state.animalLookups[0], { id: animalId, farmId, status: "ACTIVE" });
  assert.equal(state.createdRecord?.farmId, farmId);
  assert.equal(state.createdRecord?.feedingDate instanceof Date, true);
  assert.equal((state.createdRecord?.quantity as MockDecimal).toString(), "12.500");
  assert.equal(state.audits.length, 1);
  assert.equal(state.revalidated[0], "/feeding");

  reset();
  state.feedingRecords.push({
    id: "55555555-5555-4555-8555-555555555555",
    farmId,
    animalId,
    feedingDate: new Date("2026-04-10T00:00:00.000Z"),
    feedingTime: "07:30",
    feedName: "Napier grass",
    quantity: new MockDecimal("12.500"),
    unit: "kg",
    notes: "Freshly cut",
    recordedByUserId: userId,
    createdAt: new Date("2026-04-10T07:30:00.000Z"),
    deletedAt: null,
    deletedByUserId: null,
  });
  const corrected = await correctFeedingRecord(
    { success: false, message: "" },
    validFormData({
      recordId: "55555555-5555-4555-8555-555555555555",
      feedingDate: "2026-04-11",
      feedingTime: "08:15",
      feedName: "Hay",
      quantity: "10.250",
      unit: "kg",
      notes: "Corrected entry",
    }),
  );
  assert.deepEqual(corrected, { success: true, message: "Feeding record corrected successfully." });
  assert.equal(state.feedingRecords[0].feedName, "Hay");
  assert.equal(state.feedingRecords[0].feedingDate.toISOString(), "2026-04-11T00:00:00.000Z");
  assert.equal(state.audits[0].action, "FEEDING_RECORD_CORRECTED");
  assert.equal(state.revalidated.includes("/feeding"), true);

  reset();
  state.feedingRecords.push({
    id: "55555555-5555-4555-8555-555555555555",
    farmId,
    animalId,
    feedingDate: new Date("2026-04-10T00:00:00.000Z"),
    feedingTime: "07:30",
    feedName: "Napier grass",
    quantity: new MockDecimal("12.500"),
    unit: "kg",
    notes: null,
    recordedByUserId: userId,
    createdAt: new Date("2026-04-10T07:30:00.000Z"),
    deletedAt: null,
    deletedByUserId: null,
  });
  const deleted = await softDeleteFeedingRecord(
    { success: false, message: "" },
    validFormData({ recordId: "55555555-5555-4555-8555-555555555555" }),
  );
  assert.deepEqual(deleted, { success: true, message: "Feeding record deleted." });
  assert.equal(state.feedingRecords[0].deletedAt instanceof Date, true);
  assert.equal(state.feedingRecords[0].deletedByUserId, userId);
  assert.equal(state.audits[0].action, "FEEDING_RECORD_SOFT_DELETED");
  assert.equal(state.revalidated.includes(`/animals/${animalId}`), true);

  reset();
  state.feedingRecords.push({
    id: "55555555-5555-4555-8555-555555555555",
    farmId: foreignFarmId,
    animalId,
    feedingDate: new Date("2026-04-10T00:00:00.000Z"),
    feedingTime: "07:30",
    feedName: "Foreign entry",
    quantity: new MockDecimal("9.000"),
    unit: "kg",
    notes: null,
    recordedByUserId: userId,
    createdAt: new Date("2026-04-10T07:30:00.000Z"),
    deletedAt: null,
    deletedByUserId: null,
  });
  const foreignCorrection = await correctFeedingRecord(
    { success: false, message: "" },
    validFormData({ recordId: "55555555-5555-4555-8555-555555555555" }),
  );
  assert.equal(foreignCorrection.success, false);
  assert.equal(state.feedingRecords[0].feedName, "Foreign entry");
  assert.equal(state.audits.length, 0);

  reset();
  state.role = "OPERATOR";
  const dailyResult = await getDailyFeedingData("2026-04-10");
  assert.equal(dailyResult.status, "ready");
  assert.equal(state.queryArgs[1].args.where.deletedAt, null);
  assert.equal(state.queryArgs[1].args.where.farmId, farmId);
  if (dailyResult.status === "ready") {
    assert.equal(dailyResult.data.records[0].quantity, "12.500");
    assert.equal(dailyResult.data.canManageRecords, false);
  }

  reset();
  state.failFeedingQuery = true;
  const loggedErrors: unknown[][] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => loggedErrors.push(args);
  try {
    const unavailableResult = await getDailyFeedingData("2026-12-23");
    assert.equal(unavailableResult.status, "unavailable");
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(loggedErrors[0]?.[0], "Failed to load daily feeding records.");
  assert.equal(loggedErrors[0]?.[1], "test database query failure");

  reset();
  state.animalAvailable = false;
  const unavailable = await createFeedingRecord({ success: false, message: "" }, validFormData());
  assert.equal(unavailable.success, false);
  assert.equal(state.createdRecord, null);
  assert.equal(state.audits.length, 0);

  reset();
  state.role = "OPERATOR";
  const operatorCorrection = await correctFeedingRecord(
    { success: false, message: "" },
    validFormData({ recordId: "55555555-5555-4555-8555-555555555555" }),
  );
  const operatorDeletion = await softDeleteFeedingRecord(
    { success: false, message: "" },
    validFormData({ recordId: "55555555-5555-4555-8555-555555555555" }),
  );
  assert.equal(operatorCorrection.success, false);
  assert.equal(operatorDeletion.success, false);
  assert.equal(state.transactionCalls, 0);

  reset();
  state.authorized = false;
  const denied = await createFeedingRecord({ success: false, message: "" }, validFormData());
  assert.equal(denied.success, false);
  assert.equal(state.transactionCalls, 0);

  ModuleLoader._load = originalLoad;
  ModuleLoader._resolveFilename = originalResolve;
}
