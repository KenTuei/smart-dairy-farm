/* eslint-disable @typescript-eslint/no-require-imports -- Tests load the real query module behind isolated server dependency doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma test doubles record query constraints and return controlled fixtures. */
import assert from "node:assert/strict";
import path from "node:path";
import {
  getNairobiProductionDate,
  milkProductionEntrySchema,
  getMilkReportDateRange,
  toPrismaProductionDate,
} from "@/backend/milk/validation";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const farmId = "11111111-1111-4111-8111-111111111111";
const foreignFarmId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "22222222-2222-4222-8222-222222222222";
const cowOneId = "33333333-3333-4333-8333-333333333333";
const cowTwoId = "44444444-4444-4444-8444-444444444444";
const cowThreeId = "55555555-5555-4555-8555-555555555555";
const cowFourId = "66666666-6666-4666-8666-666666666666";
const foreignCowId = "77777777-7777-4777-8777-777777777777";
const existingRecordId = "88888888-8888-4888-8888-888888888888";
const foreignRecordId = "99999999-9999-4999-8999-999999999999";
const operatorRecordId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

type State = {
  role: "OWNER" | "OPERATOR";
  session: boolean;
  userActive: boolean;
  membershipActive: boolean;
  farmActive: boolean;
  farmStatus: "ready" | "missing" | "multiple";
  calls: [string, any][];
  animals: any[];
  productions: any[];
  rawQueries: { strings: string[]; values: unknown[] }[];
  audits: any[];
  failAudit: boolean;
  failRawQuery: boolean;
};

const state: State = {
  role: "OWNER", session: true, userActive: true, membershipActive: true, farmActive: true, farmStatus: "ready", calls: [], animals: [], productions: [], rawQueries: [], audits: [], failAudit: false, failRawQuery: false,
};

class MockDecimal {
  constructor(private readonly value: string | number) {}
  toString() { return String(this.value); }
}

class MockPrismaError extends Error {
  constructor(readonly code: string, readonly meta: { target?: unknown } = {}) { super(code); }
}

let recordCounter = 0;
let transactionTail: Promise<void> = Promise.resolve();

function record(id: string, animalId: string, farm: string, date: string, session: "MORNING" | "EVENING", litres: string, deletedAt: Date | null = null) {
  return {
    id, animalId, farmId: farm, productionDate: toPrismaProductionDate(date), session,
    quantityLitres: litres, createdAt: new Date(`${date}T10:00:00.000Z`), deletedAt,
    submittedBy: { fullName: "Farm Operator" },
  };
}

function reset() {
  state.role = "OWNER";
  state.session = true;
  state.userActive = true;
  state.membershipActive = true;
  state.farmActive = true;
  state.farmStatus = "ready";
  state.calls = [];
  state.audits = [];
  state.failAudit = false;
  state.failRawQuery = false;
  recordCounter = 0;
  transactionTail = Promise.resolve();
  state.animals = [
    { id: cowOneId, farmId, animalCode: "JF-001", name: "Kijani", sex: "FEMALE", status: "ACTIVE" },
    { id: cowTwoId, farmId, animalCode: "JF-002", name: "Maua", sex: "FEMALE", status: "ACTIVE" },
    { id: cowThreeId, farmId, animalCode: "JF-003", name: null, sex: "FEMALE", status: "ACTIVE" },
    { id: cowFourId, farmId, animalCode: "JF-004", name: "Tulia", sex: "FEMALE", status: "ACTIVE" },
    { id: foreignCowId, farmId: foreignFarmId, animalCode: "OTHER-001", name: "Foreign cow", sex: "FEMALE", status: "ACTIVE" },
  ];
  state.productions = [
    record("entry-1", cowOneId, farmId, "2026-04-10", "MORNING", "8.50"),
    record("entry-2", cowOneId, farmId, "2026-04-10", "EVENING", "0.00"),
    record("entry-3", cowTwoId, farmId, "2026-04-10", "EVENING", "6.25"),
    record("entry-4", cowThreeId, farmId, "2026-04-10", "MORNING", "0.00"),
    record("entry-deleted", cowOneId, farmId, "2026-04-10", "MORNING", "900.00", new Date("2026-04-11T00:00:00.000Z")),
    record("entry-foreign", foreignCowId, foreignFarmId, "2026-04-10", "MORNING", "999.99"),
    record("history-old-morning", cowOneId, farmId, "2026-04-09", "MORNING", "7.25"),
  ];
  state.rawQueries = [];
}

function cents(value: string | number) {
  const [whole, fraction = ""] = String(value).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

function dateDaysFrom(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function aggregateDay(animalId: string, animalCode: string, productionDate: string, morning: string, evening: string, counts = { morning: 1, evening: 1 }) {
  return {
    animalId, animalCode, name: null, productionDate, morningLitres: morning, eveningLitres: evening,
    morningCount: counts.morning, eveningCount: counts.evening,
  };
}

const prisma = {
  $queryRaw: async (parts: TemplateStringsArray, ...values: any[]) => {
    state.calls.push(["milkReduction.$queryRaw", { strings: [...parts], values }]);
    state.rawQueries.push({ strings: [...parts], values });
    if (state.failRawQuery) throw new Error("Database query failed");
    const grouped = new Map<string, any>();
    for (const item of state.productions) {
      if (item.farmId !== values[0] || item.deletedAt !== null || item.productionDate > values[1]) continue;
      const productionDate = item.productionDate.toISOString().slice(0, 10);
      const key = `${item.animalId}:${productionDate}`;
      const animal = state.animals.find((candidate) => candidate.id === item.animalId && candidate.farmId === item.farmId);
      if (!animal) continue;
      const row = grouped.get(key) ?? {
        animalId: item.animalId, animalCode: animal.animalCode, name: animal.name, productionDate,
        morningLitres: "0.00", eveningLitres: "0.00", morningCount: 0, eveningCount: 0,
      };
      if (item.session === "MORNING") {
        row.morningLitres = ((cents(row.morningLitres) + cents(item.quantityLitres)) / 100).toFixed(2);
        row.morningCount++;
      } else {
        row.eveningLitres = ((cents(row.eveningLitres) + cents(item.quantityLitres)) / 100).toFixed(2);
        row.eveningCount++;
      }
      grouped.set(key, row);
    }
    return [...grouped.values()];
  },
  userFarmMembership: {
    findUnique: async ({ where }: any) => {
      state.calls.push(["membership.findUnique", { where }]);
      if (!state.membershipActive) return {
        userId, farmId: where.userId_farmId.farmId, role: state.role, isActive: false,
        user: { id: userId, fullName: "Farm User", email: "user@example.test", isActive: state.userActive },
        farm: { id: where.userId_farmId.farmId, name: "JTUEI FARM", isActive: state.farmActive },
      };
      return {
        userId, farmId: where.userId_farmId.farmId, role: state.role, isActive: true,
        user: { id: userId, fullName: "Farm User", email: "user@example.test", isActive: state.userActive },
        farm: { id: where.userId_farmId.farmId, name: "JTUEI FARM", isActive: state.farmActive },
      };
    },
  },
  animal: {
    findMany: async (args: any) => {
      state.calls.push(["animal.findMany", args]);
      const filter = args.select.milkProductions.where;
      assert.equal(args.where.farmId, farmId);
      assert.equal(filter.farmId, farmId);
      assert.equal(filter.deletedAt, null);
      return state.animals.filter((animal) => animal.farmId === args.where.farmId).map((animal) => ({
        id: animal.id,
        animalCode: animal.animalCode,
        name: animal.name,
        milkProductions: state.productions
          .filter((item) => item.animalId === animal.id && item.farmId === filter.farmId && item.deletedAt === null && item.productionDate.getTime() === filter.productionDate.getTime())
          .map(({ id, session, quantityLitres, createdAt, submittedBy }) => ({ id, session, quantityLitres, createdAt, submittedBy })),
      }));
    },
    findFirst: async ({ where }: any) => {
      state.calls.push(["animal.findFirst", { where }]);
      return state.animals.find((animal) => animal.id === where.id && animal.farmId === where.farmId)
        ? (({ id, animalCode, name }) => ({ id, animalCode, name }))(state.animals.find((animal) => animal.id === where.id && animal.farmId === where.farmId))
        : null;
    },
  },
  $transaction: async (operation: (transaction: any) => unknown) => {
    const previous = transactionTail;
    let release!: () => void;
    transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const productions = state.productions.map((item) => ({ ...item }));
    const audits = [...state.audits];
    const transaction = {
      animal: {
        findFirst: async ({ where }: any) => {
          state.calls.push(["transaction.animal.findFirst", { where }]);
          return state.animals.find((animal) => animal.id === where.id && animal.farmId === where.farmId &&
            (where.sex === undefined || animal.sex === where.sex) && (where.status === undefined || animal.status === where.status))
            ? { id: where.id, animalCode: state.animals.find((animal) => animal.id === where.id)?.animalCode }
            : null;
        },
      },
      milkProduction: {
        create: async ({ data }: any) => {
          state.calls.push(["transaction.milkProduction.create", { data }]);
          const duplicate = productions.some((item) => item.farmId === data.farmId && item.animalId === data.animalId && item.productionDate.getTime() === data.productionDate.getTime() && item.session === data.session && item.deletedAt === null);
          if (duplicate) throw new MockPrismaError("P2002", { target: "milk_productions_active_farm_animal_date_session_key" });
          const entry = {
            id: `milk-${++recordCounter}`,
            ...data,
            quantityLitres: data.quantityLitres instanceof MockDecimal ? data.quantityLitres : new MockDecimal(data.quantityLitres),
            createdAt: new Date("2026-04-10T12:00:00.000Z"),
            deletedAt: null,
            deletedByUserId: null,
          };
          productions.push(entry);
          return entry;
        },
        findFirst: async ({ where }: any) => {
          state.calls.push(["transaction.milkProduction.findFirst", { where }]);
          const entry = productions.find((item) => item.id === where.id && item.farmId === where.farmId && item.deletedAt === null);
          return entry ? { ...entry } : null;
        },
        update: async ({ where, data }: any) => {
          state.calls.push(["transaction.milkProduction.update", { where, data }]);
          const entry = productions.find((item) => item.id === where.id && item.farmId === where.farmId && item.deletedAt === null);
          if (!entry) throw new MockPrismaError("P2025");
          if (data.deletedAt === undefined) {
            const duplicate = productions.some((item) => item.id !== entry.id && item.farmId === where.farmId && item.animalId === (data.animalId ?? entry.animalId) && item.productionDate.getTime() === (data.productionDate ?? entry.productionDate).getTime() && item.session === (data.session ?? entry.session) && item.deletedAt === null);
            if (duplicate) throw new MockPrismaError("P2002", { target: "milk_productions_active_farm_animal_date_session_key" });
          }
          Object.assign(entry, data);
          return entry;
        },
      },
      auditLog: {
        create: async ({ data }: any) => {
          state.calls.push(["transaction.auditLog.create", { data }]);
          if (state.failAudit) throw new Error("audit storage unavailable");
          audits.push(data);
          return data;
        },
      },
    };
    try {
      const result = await operation(transaction);
      state.productions = productions;
      state.audits = audits;
      return result;
    } finally {
      release();
    }
  },
  milkProduction: {
    findMany: async (args: any) => {
      state.calls.push(["milkProduction.findMany", args]);
      const where = args.where;
      assert.equal(where.farmId, farmId);
      assert.equal(where.deletedAt, null);
      const range = where.productionDate ?? {};
      const dateDirection = args.orderBy?.[0]?.productionDate === "asc" ? 1 : -1;
      return state.productions
        .filter((item) => item.farmId === where.farmId && (!where.animalId || item.animalId === where.animalId) && item.deletedAt === null)
        .filter((item) => !range.gte || item.productionDate >= range.gte)
        .filter((item) => !range.lte || item.productionDate <= range.lte)
        .sort((left, right) => dateDirection * (left.productionDate.getTime() - right.productionDate.getTime()) || left.session.localeCompare(right.session))
        .map(({ id, animalId, productionDate: date, session, quantityLitres, createdAt, submittedBy }) => ({
          id, animalId, productionDate: date, session, quantityLitres, createdAt, submittedBy,
          ...(args.select.animal ? { animal: state.animals.find((animal) => animal.id === animalId) } : {}),
        }));
    },
  },
};

const mockModules: Record<string, unknown> = {
  "server-only": {},
  "@prisma/client": {
    Prisma: {
      Decimal: MockDecimal,
      PrismaClientKnownRequestError: MockPrismaError,
      TransactionIsolationLevel: { Serializable: "Serializable" },
    },
  },
  "@/backend/db/prisma": { prisma },
  "@/backend/auth/options": { authOptions: {} },
  "@/backend/farms/farm-context": {
    getFarmContext: async () => state.farmStatus === "ready"
      ? { status: "ready", farm: { id: farmId, name: "JTUEI FARM" } }
      : { status: state.farmStatus },
  },
  "next-auth/next": { getServerSession: async () => state.session ? { user: { id: userId } } : null },
  "next/cache": { revalidatePath: (path: string) => state.calls.push(["revalidatePath", path]) },
};

const originalLoad = ModuleLoader._load;
ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request in mockModules) return mockModules[request];
  return originalLoad.call(this, request, parent, isMain);
};

const queries = require(path.resolve(__dirname, "queries.ts")) as typeof import("./queries");
const actions = require(path.resolve(__dirname, "actions.ts")) as typeof import("./actions");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const initialActionState = { success: false, message: "" };
function entryForm(overrides: Record<string, string> = {}) {
  return form({
    animalId: cowOneId,
    productionDate: "2026-04-10",
    session: "MORNING",
    quantityLitres: "8.50",
    ...overrides,
  });
}

function storedEntry(overrides: Record<string, any> = {}) {
  return {
    id: "milk-existing",
    farmId,
    animalId: cowOneId,
    productionDate: toPrismaProductionDate("2026-04-10"),
    session: "MORNING",
    quantityLitres: new MockDecimal("8.50"),
    submittedByUserId: "original-submitter",
    createdAt: new Date("2026-04-10T12:00:00.000Z"),
    deletedAt: null,
    deletedByUserId: null,
    ...overrides,
  };
}

export async function runMilkTests() {
  const validBase = {
    animalId: cowOneId,
    productionDate: "2026-04-10",
    session: "MORNING",
    quantityLitres: "8.50",
  };
  assert.equal(milkProductionEntrySchema.safeParse(validBase).success, true, "valid date, UUID, session and decimal are accepted");
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, quantityLitres: "0" }).success, true, "zero litres is a valid explicit reading");
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, quantityLitres: "0.01" }).success, true);
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, quantityLitres: "9999.99" }).success, true);
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, animalId: "not-a-uuid" }).success, false);
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, productionDate: "2026-02-30" }).success, false, "invalid calendar dates are rejected");
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, productionDate: "10/04/2026" }).success, false);
  assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, session: "NOON" }).success, false);
  for (const quantity of ["-0.01", "8.555", "10000", "1e3", "NaN", ""]) {
    assert.equal(milkProductionEntrySchema.safeParse({ ...validBase, quantityLitres: quantity }).success, false, `${quantity || "empty"} quantity is rejected`);
  }

  assert.equal(getNairobiProductionDate(new Date("2026-04-10T20:59:59.000Z")), "2026-04-10", "date before Nairobi midnight remains on the current farm date");
  assert.equal(getNairobiProductionDate(new Date("2026-04-10T21:00:00.000Z")), "2026-04-11", "date after the Nairobi UTC boundary advances to the next farm date");
  assert.equal(toPrismaProductionDate("2026-04-10").toISOString(), "2026-04-10T00:00:00.000Z", "date-only values map without browser-local timezone drift");

  const latestWarningDate = "2026-04-15";
  const warningRows: any[] = [];
  const addSeries = (id: string, code: string, baselineTotal: string, baselineCount: number, latestTotal: string) => {
    for (let day = 1; day <= baselineCount; day++) {
      const date = dateDaysFrom(latestWarningDate, -day);
      const half = (Number(baselineTotal) / 2).toFixed(2);
      warningRows.push(aggregateDay(id, code, date, half, half));
    }
    const latestHalf = (Number(latestTotal) / 2).toFixed(2);
    warningRows.push(aggregateDay(id, code, latestWarningDate, latestHalf, latestHalf));
  };
  addSeries(cowOneId, "JF-001", "10.00", 5, "8.00"); // exactly 20% and 2 litres
  addSeries(cowTwoId, "JF-002", "5.00", 5, "4.00"); // 20%, but only 1 litre
  addSeries(cowThreeId, "JF-003", "20.00", 5, "17.00"); // 3 litres, but only 15%
  addSeries(cowFourId, "JF-004", "10.00", 4, "8.00");
  warningRows.push(aggregateDay(cowFourId, "JF-004", dateDaysFrom(latestWarningDate, -15), "5.00", "5.00")); // outside baseline window
  const incompleteCow = "88888888-2222-4888-8888-888888888888";
  for (let day = 1; day <= 4; day++) warningRows.push(aggregateDay(incompleteCow, "JF-005", dateDaysFrom(latestWarningDate, -day), "5.00", "5.00"));
  warningRows.push(aggregateDay(incompleteCow, "JF-005", dateDaysFrom(latestWarningDate, -5), "100.00", "0.00", { morning: 1, evening: 0 }));
  warningRows.push(aggregateDay(incompleteCow, "JF-005", latestWarningDate, "4.00", "4.00"));
  addSeries("99999999-2222-4999-8999-999999999999", "JF-006", "10.00", 5, "0.00"); // recorded zero is complete and qualifies
  addSeries("aaaaaaaa-2222-4aaa-8aaa-aaaaaaaaaaaa", "JF-007", "10.00", 5, "10.00"); // latest complete day has no reduction
  const warnings = queries.calculateMilkProductionReductionWarnings(warningRows);
  assert.deepEqual(warnings.map((warning: any) => warning.animal.animalCode).sort(), ["JF-001", "JF-006"], "only cows meeting both reduction thresholds and baseline requirements are flagged");
  const qualifyingWarning = warnings.find((warning: any) => warning.animal.animalCode === "JF-001");
  const zeroYieldWarning = warnings.find((warning: any) => warning.animal.animalCode === "JF-006");
  assert.ok(qualifyingWarning);
  assert.ok(zeroYieldWarning);
  assert.equal(qualifyingWarning.baselineDays, 5);
  assert.equal(qualifyingWarning.reductionPercent, 20);
  assert.equal(zeroYieldWarning.latestDailyLitres, 0, "two explicitly recorded zero sessions make a complete zero-litre day");
  assert.equal(warnings.some((warning: any) => warning.animal.id === incompleteCow), false, "incomplete baseline days do not count toward the five-day minimum");

  reset();
  state.productions = [];
  for (let day = 1; day <= 5; day++) {
    const date = dateDaysFrom(latestWarningDate, -day);
    state.productions.push(record(`baseline-am-${day}`, cowOneId, farmId, date, "MORNING", "5.00"));
    state.productions.push(record(`baseline-pm-${day}`, cowOneId, farmId, date, "EVENING", "5.00"));
  }
  state.productions.push(record("warning-latest-am", cowOneId, farmId, latestWarningDate, "MORNING", "4.00"));
  state.productions.push(record("warning-latest-pm", cowOneId, farmId, latestWarningDate, "EVENING", "4.00"));
  state.productions.push(record("warning-deleted-session", cowOneId, farmId, latestWarningDate, "MORNING", "900.00", new Date("2026-04-16T00:00:00.000Z")));
  state.productions.push(record("warning-foreign-session", foreignCowId, foreignFarmId, latestWarningDate, "MORNING", "999.00"));
  const scopedWarnings = await queries.getMilkProductionReductionWarnings(latestWarningDate);
  assert.equal(scopedWarnings.status, "ready");
  if (scopedWarnings.status !== "ready") throw new Error("Expected farm-scoped reduction warnings");
  assert.equal(scopedWarnings.data.length, 1, "foreign and soft-deleted rows cannot affect warning results");
  assert.equal(scopedWarnings.data[0].animal.id, cowOneId);
  assert.equal(scopedWarnings.data[0].latestDailyLitres, 8);
  const reductionQuery = state.rawQueries.at(-1);
  assert.equal(reductionQuery?.values[0], farmId, "warning query receives only server-derived farm context");
  const reductionSql = reductionQuery?.strings.join("") ?? "";
  assert.equal(reductionSql.includes('mp."farmId" = '), true, "SQL uses the migrated quoted farmId column");
  assert.equal(reductionSql.includes('mp."animalId"'), true, "SQL uses the migrated quoted animalId column");
  assert.equal(reductionSql.includes('mp."productionDate"'), true, "SQL uses the migrated quoted productionDate column");
  assert.equal(reductionSql.includes('mp."quantityLitres"'), true, "SQL uses the migrated quoted quantityLitres column");
  assert.equal(reductionSql.includes('mp."deletedAt" IS NULL'), true, "SQL excludes soft-deleted records with the migrated column name");
  assert.equal(reductionSql.includes('a."animalCode"'), true, "SQL uses the migrated quoted animalCode column");

  reset();
  state.productions = [];
  const latestCompleteDate = "2026-04-10";
  for (let day = 1; day <= 5; day++) {
    const date = dateDaysFrom(latestCompleteDate, -day);
    state.productions.push(record(`late-baseline-am-${day}`, cowOneId, farmId, date, "MORNING", "6.00"));
    state.productions.push(record(`late-baseline-pm-${day}`, cowOneId, farmId, date, "EVENING", "4.00"));
  }
  state.productions.push(record("late-latest-am", cowOneId, farmId, latestCompleteDate, "MORNING", "4.00"));
  state.productions.push(record("late-latest-pm", cowOneId, farmId, latestCompleteDate, "EVENING", "4.00"));
  state.productions.push(record("late-incomplete-am", cowOneId, farmId, "2026-04-11", "MORNING", "100.00"));
  state.productions.push(record("late-incomplete-pm", cowOneId, farmId, "2026-04-12", "EVENING", "100.00"));
  state.productions.push(record("after-reference-am", cowOneId, farmId, "2026-04-15", "MORNING", "500.00"));
  state.productions.push(record("after-reference-pm", cowOneId, farmId, "2026-04-15", "EVENING", "500.00"));
  const laterDashboardWarnings = await queries.getMilkProductionReductionWarnings("2026-04-14");
  assert.equal(laterDashboardWarnings.status, "ready");
  if (laterDashboardWarnings.status !== "ready") throw new Error("Expected warnings for a later dashboard date");
  assert.equal(laterDashboardWarnings.data.length, 1, "qualifying warning remains when later dates are incomplete");
  const lateWarning = laterDashboardWarnings.data[0];
  assert.equal(lateWarning.latestCompleteDate, latestCompleteDate, "warning uses the cow's latest complete day, not the dashboard reference date");
  assert.equal(lateWarning.latestDailyLitres, 8);
  assert.equal(lateWarning.baselineAverageLitres, 10, "baseline is based on complete dates preceding the latest complete day");
  assert.equal(lateWarning.baselineDays, 5, "incomplete dates after the latest complete day are not counted as baseline days");
  assert.equal(lateWarning.reductionLitres, 2);
  assert.equal(lateWarning.reductionPercent, 20);
  const laterQuery = state.rawQueries.at(-1);
  assert.equal(laterQuery?.values[1] instanceof Date, true);
  assert.equal((laterQuery?.values[1] as Date).toISOString(), "2026-04-14T00:00:00.000Z", "records after the selected reference date are filtered before evaluation");

  reset();
  state.productions = [];
  state.productions.push(record("future-only-am", cowOneId, farmId, "2026-04-15", "MORNING", "500.00"));
  state.productions.push(record("future-only-pm", cowOneId, farmId, "2026-04-15", "EVENING", "500.00"));
  const futureOnlyWarnings = await queries.getMilkProductionReductionWarnings("2026-04-14");
  assert.equal(futureOnlyWarnings.status, "ready");
  if (futureOnlyWarnings.status !== "ready") throw new Error("Expected report for future-only records");
  assert.deepEqual(futureOnlyWarnings.data, [], "complete records after the reference date cannot create warnings");

  reset();
  assert.equal((await queries.getMilkProductionReductionWarnings("2026-02-30")).status, "invalid-date");
  const defaultWarnings = await queries.getMilkProductionReductionWarnings();
  assert.equal(defaultWarnings.status, "ready", "missing reference date defaults to the Nairobi calendar date");
  if (defaultWarnings.status !== "ready") throw new Error("Expected successful empty warning result");
  assert.deepEqual(defaultWarnings.data, [], "a successful query with no qualifying baseline produces an empty warning list");
  state.failRawQuery = true;
  assert.equal((await queries.getMilkProductionReductionWarnings("2026-04-10")).status, "unavailable", "database failures remain distinguishable from an empty warning result");
  state.failRawQuery = false;
  assert.deepEqual(getMilkReportDateRange("WEEK", "2026-04-12"), { startDate: "2026-04-06", endDate: "2026-04-12" }, "weekly reports run Monday through Sunday across the reference date");
  assert.deepEqual(getMilkReportDateRange("WEEK", "2026-04-13"), { startDate: "2026-04-13", endDate: "2026-04-19" }, "a Monday begins a new reporting week");
  assert.deepEqual(getMilkReportDateRange("MONTH", "2026-02-12"), { startDate: "2026-02-01", endDate: "2026-02-28" }, "monthly range uses the calendar month's final day");
  assert.deepEqual(getMilkReportDateRange("MONTH", "2024-02-29"), { startDate: "2024-02-01", endDate: "2024-02-29" }, "leap-year February includes its 29th day");

  reset();
  const ownerDaily = await queries.getDailyMilkProductionData("2026-04-10");
  assert.equal(ownerDaily.status, "ready");
  if (ownerDaily.status !== "ready") throw new Error("Expected OWNER daily production data");
  assert.equal(ownerDaily.data.canManageRecords, true, "OWNER receives management controls from server-derived permissions");
  assert.deepEqual(ownerDaily.data.farmTotals, { morningLitres: 8.5, eveningLitres: 6.25, totalLitres: 14.75 });
  assert.equal(ownerDaily.data.cows.length, 4, "daily results include farm cows with no recorded sessions and exclude foreign cows");
  assert.equal(ownerDaily.data.cows[0].sessionCompleteness, "BOTH_RECORDED");
  assert.equal(ownerDaily.data.cows[0].evening?.quantityLitres, 0, "recorded zero is present, not missing");
  assert.equal(ownerDaily.data.cows[0].totalLitres, 8.5);
  assert.equal(ownerDaily.data.cows[1].sessionCompleteness, "MORNING_MISSING");
  assert.equal(ownerDaily.data.cows[1].totalLitres, 6.25);
  assert.equal(ownerDaily.data.cows[2].sessionCompleteness, "EVENING_MISSING");
  assert.equal(ownerDaily.data.cows[2].totalLitres, 0, "a recorded zero remains a numeric total");
  assert.equal(ownerDaily.data.cows[3].sessionCompleteness, "BOTH_MISSING");
  assert.equal(ownerDaily.data.cows[3].totalLitres, null, "no entries are not silently treated as zero litres");
  assert.equal(ownerDaily.data.farmTotals.morningLitres, 8.5, "soft-deleted 900-litre row is excluded from totals");
  const dailyCall = state.calls.find(([name]) => name === "animal.findMany")?.[1];
  assert.equal(dailyCall.where.farmId, farmId, "daily cow query is scoped to the authorized farm");
  assert.equal(dailyCall.select.milkProductions.where.farmId, farmId, "nested daily production query is farm-scoped");
  assert.deepEqual(dailyCall.select.milkProductions.where.productionDate, toPrismaProductionDate("2026-04-10"));
  assert.equal(dailyCall.select.milkProductions.where.deletedAt, null, "soft-deleted rows are excluded at the database query");

  const weeklyReport = await queries.getMilkProductionReport("WEEK", "2026-04-12");
  assert.equal(weeklyReport.status, "ready");
  if (weeklyReport.status !== "ready") throw new Error("Expected weekly milk report");
  assert.deepEqual({ start: weeklyReport.data.startDate, end: weeklyReport.data.endDate }, { start: "2026-04-06", end: "2026-04-12" });
  assert.deepEqual(weeklyReport.data.farmTotals, { morningLitres: 15.75, eveningLitres: 6.25, totalLitres: 22 });
  assert.equal(weeklyReport.data.daysWithProduction, 2);
  assert.equal(weeklyReport.data.averageDailyLitres, 11, "average divides by days with active production records");
  assert.equal(weeklyReport.data.cowsRecorded, 3, "foreign and no-entry animals are excluded from cows-recorded count");
  assert.equal(weeklyReport.data.dailyTotals.length, 7, "weekly breakdown includes every Monday-to-Sunday calendar date");
  assert.deepEqual(weeklyReport.data.dailyTotals.filter((day) => day.entryCount > 0).map((day) => [day.productionDate, day.morningLitres, day.eveningLitres, day.totalLitres]), [
    ["2026-04-09", 7.25, null, 7.25],
    ["2026-04-10", 8.5, 6.25, 14.75],
  ]);
  const noEntryDate = weeklyReport.data.dailyTotals.find((day) => day.productionDate === "2026-04-08");
  assert.ok(noEntryDate);
  assert.equal(noEntryDate.totalLitres, null, "a date with no sessions is not presented as zero production");
  assert.equal(noEntryDate.entryCount, 0);
  const reportCowOne = weeklyReport.data.cows.find((cow) => cow.animal.id === cowOneId);
  assert.ok(reportCowOne);
  assert.equal(reportCowOne.totalLitres, 15.75);
  assert.equal(reportCowOne.morningLitres, 15.75);
  assert.equal(reportCowOne.eveningLitres, 0, "recorded zero remains a recorded session and contributes zero litres");
  assert.equal(reportCowOne.missingSessionCount, 1, "missing counterpart session is reported without converting it to zero");
  assert.equal(reportCowOne.days[0].sessionCompleteness, "EVENING_MISSING");
  assert.equal(reportCowOne.days[1].sessionCompleteness, "BOTH_RECORDED", "recorded zero is not treated as a missing session");
  assert.equal(reportCowOne.days[1].evening?.quantityLitres, 0);
  const reportCall = state.calls.filter(([name]) => name === "milkProduction.findMany").at(-1)?.[1];
  assert.equal(reportCall.where.farmId, farmId, "report query is scoped to authorized farm");
  assert.equal(reportCall.where.deletedAt, null, "report query excludes soft-deleted rows");
  assert.deepEqual(reportCall.where.productionDate, { gte: toPrismaProductionDate("2026-04-06"), lte: toPrismaProductionDate("2026-04-12") });
  const monthlyReport = await queries.getMilkProductionReport("MONTH", "2026-04-15");
  assert.equal(monthlyReport.status, "ready");
  if (monthlyReport.status !== "ready") throw new Error("Expected monthly milk report");
  assert.deepEqual({ start: monthlyReport.data.startDate, end: monthlyReport.data.endDate }, { start: "2026-04-01", end: "2026-04-30" });
  assert.equal(monthlyReport.data.farmTotals.totalLitres, 22, "monthly totals include only active rows within the calendar month");
  assert.equal((await queries.getMilkProductionReport("YEAR", "2026-04-12")).status, "invalid-date", "unsupported report periods are rejected server-side");
  assert.equal((await queries.getMilkProductionReport("MONTH", "2026-02-30")).status, "invalid-date", "invalid report dates are rejected server-side");

  state.role = "OPERATOR";
  const operatorDaily = await (queries.getDailyMilkProductionData as any)("2026-04-10", foreignFarmId);
  assert.equal(operatorDaily.status, "ready", "OPERATOR has the existing farm-record read permission");
  assert.equal(operatorDaily.data.canManageRecords, false, "OPERATOR does not receive correction or deletion controls");
  assert.ok(state.calls.filter(([name]) => name === "animal.findMany").every(([, args]) => args.where.farmId === farmId), "a forged extra farm ID does not change scope");
  const operatorReport = await queries.getMilkProductionReport("MONTH", "2026-04-20");
  assert.equal(operatorReport.status, "ready", "OPERATOR may access monthly reports");

  state.calls = [];
  const history = await queries.getAnimalMilkProductionHistory(cowOneId, "2026-04-09", "2026-04-10");
  assert.equal(history.status, "ready");
  if (history.status !== "ready") throw new Error("Expected cow production history");
  assert.deepEqual(history.data.history.map((day) => day.productionDate), ["2026-04-10", "2026-04-09"]);
  assert.equal(history.data.history[0].sessionCompleteness, "BOTH_RECORDED");
  assert.equal(history.data.history[0].totalLitres, 8.5);
  assert.equal(history.data.history[1].sessionCompleteness, "EVENING_MISSING");
  const historyCall = state.calls.find(([name]) => name === "milkProduction.findMany")?.[1];
  assert.equal(historyCall.where.farmId, farmId);
  assert.equal(historyCall.where.animalId, cowOneId);
  assert.equal(historyCall.where.deletedAt, null);
  assert.equal(historyCall.where.productionDate.gte.toISOString(), "2026-04-09T00:00:00.000Z");
  assert.equal(historyCall.where.productionDate.lte.toISOString(), "2026-04-10T00:00:00.000Z");

  state.calls = [];
  const foreignHistory = await queries.getAnimalMilkProductionHistory(foreignCowId);
  assert.equal(foreignHistory.status, "not-found", "cross-farm animal histories are not disclosed");
  assert.equal(state.calls.some(([name]) => name === "milkProduction.findMany"), false, "foreign animal lookup stops before production query");
  assert.equal(state.calls.find(([name]) => name === "animal.findFirst")?.[1].where.farmId, farmId);
  assert.equal((await queries.getAnimalMilkProductionHistory("invalid-id")).status, "invalid-id");
  assert.equal((await queries.getAnimalMilkProductionHistory(cowOneId, "2026-04-11", "2026-04-10")).status, "invalid-date");
  assert.equal((await queries.getDailyMilkProductionData("2026-02-30")).status, "invalid-date");

  for (const role of ["OWNER", "OPERATOR"] as const) {
    reset();
    state.role = role;
    assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "ready", `${role} may read milk data`);
    assert.equal((await queries.getAnimalMilkProductionHistory(cowOneId)).status, "ready", `${role} may read cow history`);
    assert.equal((await queries.getMilkProductionReport("WEEK", "2026-04-10")).status, "ready", `${role} may read milk reports`);
    assert.equal((await queries.getMilkProductionReductionWarnings("2026-04-10")).status, "ready", `${role} may read production reduction warnings`);
  }

  reset();
  state.session = false;
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "anonymous callers cannot read milk totals");
  assert.equal((await queries.getMilkProductionReport("WEEK", "2026-04-10")).status, "denied", "anonymous callers cannot read milk reports");
  assert.equal((await queries.getMilkProductionReductionWarnings("2026-04-10")).status, "denied", "anonymous callers cannot read production reduction warnings");
  assert.equal(state.calls.some(([name]) => name === "animal.findMany"), false, "anonymous requests do not query milk data");
  state.session = true;
  state.userActive = false;
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "globally inactive users cannot read milk totals");
  state.userActive = true;
  state.membershipActive = false;
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "inactive memberships cannot read milk totals");
  state.membershipActive = true;
  state.farmActive = false;
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "inactive farms cannot provide milk records");
  state.farmActive = true;
  state.farmStatus = "multiple";
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "multiple active farms fail closed");
  state.farmStatus = "missing";
  assert.equal((await queries.getDailyMilkProductionData("2026-04-10")).status, "denied", "missing active farm fails closed");

  reset();
  state.productions = [];
  const ownerCreate = await actions.createMilkProduction(initialActionState, entryForm({
    quantityLitres: "0.00", farmId: foreignFarmId, userId: "forged-user",
  }));
  assert.equal(ownerCreate.success, true, "OWNER can create a milk entry including an explicit zero");
  const created = state.productions.find((item) => item.id === "milk-1");
  assert.equal(created.farmId, farmId, "create derives farm ID from authenticated context");
  assert.equal(created.submittedByUserId, userId, "create derives submitter ID from authenticated context");
  assert.equal(created.quantityLitres.toString(), "0.00", "quantity is passed to Decimal without float conversion");
  assert.equal(state.audits[0].actorUserId, userId);
  assert.equal(state.audits[0].farmId, farmId);
  assert.equal(state.audits[0].entityId, created.id);
  assert.equal(state.audits[0].details.submittedByUserId, userId);

  state.role = "OPERATOR";
  const operatorCreate = await actions.createMilkProduction(initialActionState, entryForm({ session: "EVENING", quantityLitres: "8.50" }));
  assert.equal(operatorCreate.success, true, "OPERATOR can create a milk entry");
  assert.equal(state.productions.at(-1).submittedByUserId, userId);
  state.productions.push(storedEntry({ id: operatorRecordId }));
  const beforeOperatorManage = state.productions.map((item) => ({ ...item }));
  const operatorCorrection = await actions.correctMilkProduction(initialActionState, entryForm({ recordId: operatorRecordId }));
  const operatorDelete = await actions.softDeleteMilkProduction(initialActionState, form({ recordId: operatorRecordId }));
  assert.equal(operatorCorrection.success, false, "OPERATOR cannot correct submitted entries");
  assert.equal(operatorDelete.success, false, "OPERATOR cannot soft-delete submitted entries");
  assert.equal(state.productions.length, beforeOperatorManage.length);

  state.role = "OWNER";
  const duplicate = await actions.createMilkProduction(initialActionState, entryForm({ quantityLitres: "2.25" }));
  assert.equal(duplicate.success, false, "an active duplicate is rejected by the unique database constraint");
  assert.match(duplicate.message, /already exists/i);
  assert.equal(state.productions.filter((item) => item.animalId === cowOneId && item.session === "MORNING" && item.deletedAt === null).length, 2, "only prior zero and seeded operator record remain active; duplicate was not added");

  reset();
  state.productions = [];
  const concurrent = await Promise.all([
    actions.createMilkProduction(initialActionState, entryForm()),
    actions.createMilkProduction(initialActionState, entryForm()),
  ]);
  assert.equal(concurrent.filter((result: any) => result.success).length, 1, "concurrent submissions for the same cow/session produce one success");
  assert.equal(concurrent.filter((result: any) => !result.success && /already exists/i.test(result.message)).length, 1, "losing concurrent submission receives a duplicate response");
  assert.equal(state.productions.length, 1);
  assert.equal(state.audits.length, 1, "only the committed submission receives an audit record");

  reset();
  state.productions = [];
  state.animals.find((animal) => animal.id === cowOneId).sex = "MALE";
  const maleAnimal = await actions.createMilkProduction(initialActionState, entryForm());
  assert.equal(maleAnimal.success, false, "male animals are not eligible for milk recording");
  state.animals.find((animal) => animal.id === cowOneId).sex = "FEMALE";
  state.animals.find((animal) => animal.id === cowOneId).status = "SOLD";
  const inactiveAnimal = await actions.createMilkProduction(initialActionState, entryForm());
  assert.equal(inactiveAnimal.success, false, "inactive animal records are not eligible for milk recording");
  state.animals.find((animal) => animal.id === cowOneId).status = "ACTIVE";
  const crossFarmAnimal = await actions.createMilkProduction(initialActionState, entryForm({ animalId: foreignCowId }));
  assert.equal(crossFarmAnimal.success, false, "an animal from another farm cannot receive an entry");

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  const corrected = await actions.correctMilkProduction(initialActionState, entryForm({
    recordId: existingRecordId, animalId: cowTwoId, session: "EVENING", quantityLitres: "7.25",
    farmId: foreignFarmId, userId: "forged-user",
  }));
  assert.equal(corrected.success, true, "OWNER can correct a farm-scoped milk entry");
  const correctedRecord = state.productions[0];
  assert.equal(correctedRecord.id, existingRecordId, "correction preserves the original record identity");
  assert.equal(correctedRecord.submittedByUserId, "original-submitter", "correction preserves original submission attribution");
  assert.equal(correctedRecord.farmId, farmId);
  assert.equal(correctedRecord.animalId, cowTwoId);
  assert.equal(correctedRecord.quantityLitres.toString(), "7.25");
  const correctionAudit = state.audits[0];
  assert.equal(correctionAudit.actorUserId, userId, "audit actor comes from authenticated context");
  assert.equal(correctionAudit.entityId, existingRecordId);
  assert.equal(correctionAudit.details.previous.quantityLitres, "8.50");
  assert.equal(correctionAudit.details.previous.submittedByUserId, "original-submitter");
  assert.equal(correctionAudit.details.corrected.quantityLitres, "7.25");
  assert.equal(correctionAudit.details.corrected.animalId, cowTwoId);
  assert.ok(correctionAudit.details.corrected.createdAt, "audit snapshot includes the original creation timestamp");
  const correctionRevalidatedPaths = state.calls.filter(([name]) => name === "revalidatePath").map(([, value]) => value);
  assert.ok(correctionRevalidatedPaths.includes(`/animals/${cowOneId}`), "correction revalidates the original animal profile history");
  assert.ok(correctionRevalidatedPaths.includes(`/animals/${cowTwoId}`), "correction revalidates the replacement animal profile history");
  assert.equal(correctionRevalidatedPaths.some((value) => String(value).includes("/milk/animals/")), false, "correction does not revalidate a nonexistent milk history route");

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  state.animals.find((animal) => animal.id === cowOneId).status = "DECEASED";
  const historicalCorrection = await actions.correctMilkProduction(initialActionState, entryForm({
    recordId: existingRecordId, quantityLitres: "6.75",
  }));
  assert.equal(historicalCorrection.success, true, "OWNER can correct an historical record for its now-inactive original cow");
  assert.equal(state.productions[0].animalId, cowOneId, "historical correction retains its original cow");
  assert.equal(state.productions[0].quantityLitres.toString(), "6.75");
  const historicalAnimalLookup = state.calls.find(([name, args]) => name === "transaction.animal.findFirst" && args.where.id === cowOneId)?.[1].where;
  assert.equal(historicalAnimalLookup.farmId, farmId, "inactive original animal is still farm-scoped");
  assert.equal("status" in historicalAnimalLookup, false, "same-animal correction does not require current active status");
  assert.equal("sex" in historicalAnimalLookup, false, "same-animal correction does not re-evaluate historical eligibility");

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  state.animals.find((animal) => animal.id === cowTwoId).status = "SOLD";
  const reassignedToInactive = await actions.correctMilkProduction(initialActionState, entryForm({
    recordId: existingRecordId, animalId: cowTwoId, quantityLitres: "6.75",
  }));
  assert.equal(reassignedToInactive.success, false, "OWNER cannot reassign a record to an inactive cow");
  assert.equal(state.productions[0].animalId, cowOneId, "rejected reassignment leaves the original record unchanged");
  assert.equal(state.audits.length, 0);

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  const reassignedToForeign = await actions.correctMilkProduction(initialActionState, entryForm({
    recordId: existingRecordId, animalId: foreignCowId, quantityLitres: "6.75",
  }));
  assert.equal(reassignedToForeign.success, false, "OWNER cannot reassign a record to an animal in another farm");
  assert.equal(state.productions[0].animalId, cowOneId, "cross-farm reassignment leaves the original record unchanged");
  assert.equal(state.audits.length, 0);

  reset();
  state.productions = [storedEntry({ id: foreignRecordId, farmId: foreignFarmId })];
  const foreignCorrection = await actions.correctMilkProduction(initialActionState, entryForm({ recordId: foreignRecordId }));
  const foreignDelete = await actions.softDeleteMilkProduction(initialActionState, form({ recordId: foreignRecordId }));
  assert.equal(foreignCorrection.success, false, "OWNER cannot correct another farm's record");
  assert.equal(foreignDelete.success, false, "OWNER cannot delete another farm's record");
  assert.equal(state.productions[0].deletedAt, null);
  assert.ok(state.calls.filter(([name]) => name === "transaction.milkProduction.findFirst").every(([, args]) => args.where.farmId === farmId), "record lookups always include the active farm");

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  const deleted = await actions.softDeleteMilkProduction(initialActionState, form({ recordId: existingRecordId, farmId: foreignFarmId, userId: "forged-user" }));
  assert.equal(deleted.success, true, "OWNER can soft-delete an active record");
  const deletedRecord = state.productions[0];
  assert.ok(deletedRecord.deletedAt instanceof Date);
  assert.equal(deletedRecord.deletedByUserId, userId);
  assert.equal(deletedRecord.submittedByUserId, "original-submitter");
  assert.equal(deletedRecord.quantityLitres.toString(), "8.50", "soft deletion preserves the submitted value");
  assert.equal(state.audits[0].action, "MILK_PRODUCTION_SOFT_DELETED");
  assert.equal(state.audits[0].actorUserId, userId);
  assert.equal(state.audits[0].details.previous.quantityLitres, "8.50");
  assert.equal(state.audits[0].details.deleted.deletedByUserId, userId);
  const deletionRevalidatedPaths = state.calls.filter(([name]) => name === "revalidatePath").map(([, value]) => value);
  assert.ok(deletionRevalidatedPaths.includes(`/animals/${cowOneId}`), "soft deletion revalidates the animal profile history");
  assert.equal(deletionRevalidatedPaths.some((value) => String(value).includes("/milk/animals/")), false, "soft deletion does not revalidate a nonexistent milk history route");
  const replacement = await actions.createMilkProduction(initialActionState, entryForm({ quantityLitres: "9.00" }));
  assert.equal(replacement.success, true, "soft-deleted entry no longer blocks a replacement for the same cow/date/session");
  assert.equal(state.productions.length, 2);
  assert.ok(state.productions[0].deletedAt);
  assert.equal(state.productions[1].deletedAt, null);

  reset();
  state.productions = [];
  state.failAudit = true;
  const failedCreateAudit = await actions.createMilkProduction(initialActionState, entryForm());
  assert.equal(failedCreateAudit.success, false);
  assert.equal(state.productions.length, 0, "failed creation audit rolls back the entry");
  assert.equal(state.audits.length, 0);

  reset();
  state.productions = [storedEntry({ id: existingRecordId })];
  state.failAudit = true;
  const failedCorrectionAudit = await actions.correctMilkProduction(initialActionState, entryForm({ recordId: existingRecordId, quantityLitres: "4.00" }));
  assert.equal(failedCorrectionAudit.success, false);
  assert.equal(state.productions[0].quantityLitres.toString(), "8.50", "failed correction audit rolls back the update");
  assert.equal(state.audits.length, 0);
  const failedDeleteAudit = await actions.softDeleteMilkProduction(initialActionState, form({ recordId: existingRecordId }));
  assert.equal(failedDeleteAudit.success, false);
  assert.equal(state.productions[0].deletedAt, null, "failed deletion audit rolls back soft deletion");
  assert.equal(state.audits.length, 0);

  reset();
  state.session = false;
  state.productions = [storedEntry({ id: existingRecordId })];
  const callsBeforeAnonymous = state.calls.length;
  assert.equal((await actions.createMilkProduction(initialActionState, entryForm())).success, false, "anonymous creation is rejected");
  assert.equal((await actions.correctMilkProduction(initialActionState, entryForm({ recordId: existingRecordId }))).success, false, "anonymous correction is rejected");
  assert.equal((await actions.softDeleteMilkProduction(initialActionState, form({ recordId: existingRecordId }))).success, false, "anonymous deletion is rejected");
  assert.equal(state.calls.filter(([name]) => name.startsWith("transaction.")).length, 0, "unauthorized actions do not enter transactions");
  assert.equal(state.productions.length, 1);
  assert.ok(state.calls.length >= callsBeforeAnonymous);
}
