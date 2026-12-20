import "server-only";
import type { AnimalSex, AnimalStatus } from "@prisma/client";
import { authorizeFarmPermission, hasFarmPermission, type PermissionFailure } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { getMilkReportDateRange, getNairobiProductionDate, milkProductionDateSchema, milkReportSelectionSchema, toPrismaProductionDate, type MilkReportPeriod } from "@/backend/milk/validation";

export type MilkSessionCompleteness = "BOTH_RECORDED" | "MORNING_MISSING" | "EVENING_MISSING" | "BOTH_MISSING";

export type MilkEntrySummary = {
  id: string;
  quantityLitres: number;
  createdAt: Date;
  submittedBy: { fullName: string };
};

export type DailyCowMilkSummary = {
  animal: { id: string; animalCode: string; name: string | null; sex: AnimalSex; status: AnimalStatus };
  morning: MilkEntrySummary | null;
  evening: MilkEntrySummary | null;
  totalLitres: number | null;
  sessionCompleteness: MilkSessionCompleteness;
};

export type DailyMilkProductionData = {
  farmName: string;
  productionDate: string;
  canManageRecords: boolean;
  cows: DailyCowMilkSummary[];
  farmTotals: {
    morningLitres: number | null;
    eveningLitres: number | null;
    totalLitres: number | null;
  };
};

export type MilkReportDay = {
  productionDate: string;
  morningLitres: number | null;
  eveningLitres: number | null;
  totalLitres: number | null;
  entryCount: number;
};

export type MilkReportCowDay = {
  productionDate: string;
  morning: MilkEntrySummary | null;
  evening: MilkEntrySummary | null;
  sessionCompleteness: MilkSessionCompleteness;
};

export type MilkReportCow = {
  animal: { id: string; animalCode: string; name: string | null };
  morningLitres: number | null;
  eveningLitres: number | null;
  totalLitres: number;
  daysWithProduction: number;
  missingSessionCount: number;
  days: MilkReportCowDay[];
};

export type MilkProductionReport = {
  farmName: string;
  period: MilkReportPeriod;
  startDate: string;
  endDate: string;
  farmTotals: { morningLitres: number | null; eveningLitres: number | null; totalLitres: number | null };
  averageDailyLitres: number | null;
  daysWithProduction: number;
  cowsRecorded: number;
  dailyTotals: MilkReportDay[];
  cows: MilkReportCow[];
};

export type MilkProductionReductionWarning = {
  animal: { id: string; animalCode: string; name: string | null };
  latestCompleteDate: string;
  latestDailyLitres: number;
  baselineAverageLitres: number;
  reductionLitres: number;
  reductionPercent: number;
  baselineDays: number;
};

export type MilkReductionDailyAggregate = {
  animalId: string;
  animalCode: string;
  name: string | null;
  productionDate: string;
  morningLitres: string | number;
  eveningLitres: string | number;
  morningCount: number;
  eveningCount: number;
};

export type MilkQueryResult<T> =
  | { status: "ready"; data: T }
  | { status: "denied"; reason: PermissionFailure }
  | { status: "invalid-date" }
  | { status: "invalid-id" }
  | { status: "not-found" }
  | { status: "unavailable" };

type RawMilkEntry = {
  id: string;
  session: "MORNING" | "EVENING";
  quantityLitres: { toString(): string } | string | number;
  createdAt: Date;
  submittedBy: { fullName: string };
};

function completeness(morning: MilkEntrySummary | null, evening: MilkEntrySummary | null): MilkSessionCompleteness {
  if (morning && evening) return "BOTH_RECORDED";
  if (!morning && !evening) return "BOTH_MISSING";
  return morning ? "EVENING_MISSING" : "MORNING_MISSING";
}

function toCents(quantity: RawMilkEntry["quantityLitres"]): number {
  const value = typeof quantity === "object" ? quantity.toString() : String(quantity);
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

function fromCents(cents: number): number {
  return cents / 100;
}

function mapEntry(entry: RawMilkEntry): MilkEntrySummary {
  return {
    id: entry.id,
    quantityLitres: fromCents(toCents(entry.quantityLitres)),
    createdAt: entry.createdAt,
    submittedBy: entry.submittedBy,
  };
}

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function dateOffset(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return dateOnly(value);
}

function decimalCents(value: string | number): number {
  return toCents(String(value));
}

/** Purely evaluates per-cow daily aggregates while retaining decimal precision as integer cents. */
export function calculateMilkProductionReductionWarnings(
  rows: MilkReductionDailyAggregate[],
): MilkProductionReductionWarning[] {
  const byAnimal = new Map<string, MilkReductionDailyAggregate[]>();
  for (const row of rows) {
    if (row.morningCount < 1 || row.eveningCount < 1) continue;
    const days = byAnimal.get(row.animalId) ?? [];
    days.push(row);
    byAnimal.set(row.animalId, days);
  }

  const warnings: MilkProductionReductionWarning[] = [];
  for (const [animalId, completeDays] of byAnimal) {
    completeDays.sort((left, right) => right.productionDate.localeCompare(left.productionDate));
    const latest = completeDays[0];
    const baselineStart = dateOffset(latest.productionDate, -14);
    const baselineDays = completeDays.filter((day) => day.productionDate >= baselineStart && day.productionDate < latest.productionDate);
    if (baselineDays.length < 5) continue;

    const latestCents = decimalCents(latest.morningLitres) + decimalCents(latest.eveningLitres);
    const baselineTotalCents = baselineDays.reduce((sum, day) => sum + decimalCents(day.morningLitres) + decimalCents(day.eveningLitres), 0);
    const count = baselineDays.length;
    const reductionNumeratorCents = baselineTotalCents - latestCents * count;
    if (reductionNumeratorCents < 200 * count) continue;
    if (latestCents * count * 100 > baselineTotalCents * 80) continue;

    const baselineAverageCents = baselineTotalCents / count;
    const reductionCents = baselineAverageCents - latestCents;
    warnings.push({
      animal: { id: animalId, animalCode: latest.animalCode, name: latest.name },
      latestCompleteDate: latest.productionDate,
      latestDailyLitres: latestCents / 100,
      baselineAverageLitres: baselineAverageCents / 100,
      reductionLitres: reductionCents / 100,
      reductionPercent: baselineAverageCents === 0 ? 0 : (reductionCents / baselineAverageCents) * 100,
      baselineDays: count,
    });
  }

  return warnings.sort((left, right) => right.reductionLitres - left.reductionLitres);
}

/** Uses the existing shared farm-record read permission, granted to both OWNER and OPERATOR. */
async function authorizeMilkRead() {
  return authorizeFarmPermission("farm.records.read");
}

export async function getDailyMilkProductionData(productionDate?: string): Promise<MilkQueryResult<DailyMilkProductionData>> {
  const access = await authorizeMilkRead();
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const requestedDate = productionDate ?? getNairobiProductionDate();
  const parsedDate = milkProductionDateSchema.safeParse(requestedDate);
  if (!parsedDate.success) return { status: "invalid-date" };

  try {
    const { farm } = access.context;
    const dbDate = toPrismaProductionDate(parsedDate.data);
    const animals = await prisma.animal.findMany({
      where: { farmId: farm.id },
      orderBy: { animalCode: "asc" },
      select: {
        id: true,
        animalCode: true,
        name: true,
        sex: true,
        status: true,
        milkProductions: {
          where: { farmId: farm.id, productionDate: dbDate, deletedAt: null },
          orderBy: { session: "asc" },
          select: {
            id: true,
            session: true,
            quantityLitres: true,
            createdAt: true,
            submittedBy: { select: { fullName: true } },
          },
        },
      },
    });

    let farmMorningCents = 0;
    let farmEveningCents = 0;
    let farmMorningCount = 0;
    let farmEveningCount = 0;

    const cows: DailyCowMilkSummary[] = animals.map((animal) => {
      const entries = animal.milkProductions as RawMilkEntry[];
      const morningRow = entries.find((entry) => entry.session === "MORNING");
      const eveningRow = entries.find((entry) => entry.session === "EVENING");
      const morning = morningRow ? mapEntry(morningRow) : null;
      const evening = eveningRow ? mapEntry(eveningRow) : null;
      const morningCents = morningRow ? toCents(morningRow.quantityLitres) : 0;
      const eveningCents = eveningRow ? toCents(eveningRow.quantityLitres) : 0;

      if (morningRow) {
        farmMorningCents += morningCents;
        farmMorningCount++;
      }
      if (eveningRow) {
        farmEveningCents += eveningCents;
        farmEveningCount++;
      }

      return {
        animal: { id: animal.id, animalCode: animal.animalCode, name: animal.name, sex: animal.sex, status: animal.status },
        morning,
        evening,
        totalLitres: morningRow || eveningRow ? fromCents(morningCents + eveningCents) : null,
        sessionCompleteness: completeness(morning, evening),
      };
    });

    const farmHasEntries = farmMorningCount > 0 || farmEveningCount > 0;
    return {
      status: "ready",
      data: {
        farmName: farm.name,
        productionDate: parsedDate.data,
        canManageRecords: hasFarmPermission(access.context.role, "operational.records.correct") &&
          hasFarmPermission(access.context.role, "operational.records.delete"),
        cows,
        farmTotals: {
          morningLitres: farmMorningCount ? fromCents(farmMorningCents) : null,
          eveningLitres: farmEveningCount ? fromCents(farmEveningCents) : null,
          totalLitres: farmHasEntries ? fromCents(farmMorningCents + farmEveningCents) : null,
        },
      },
    };
  } catch {
    return { status: "unavailable" };
  }
}

/** Builds period totals from active session rows; no stored summary or browser farm ID is used. */
export async function getMilkProductionReport(
  periodInput: unknown,
  referenceDate?: string,
): Promise<MilkQueryResult<MilkProductionReport>> {
  const access = await authorizeMilkRead();
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const parsed = milkReportSelectionSchema.safeParse({
    period: periodInput,
    referenceDate: referenceDate ?? getNairobiProductionDate(),
  });
  if (!parsed.success) return { status: "invalid-date" };
  const { startDate, endDate } = getMilkReportDateRange(parsed.data.period, parsed.data.referenceDate);

  try {
    const { farm } = access.context;
    const rows = await prisma.milkProduction.findMany({
      where: {
        farmId: farm.id,
        productionDate: { gte: toPrismaProductionDate(startDate), lte: toPrismaProductionDate(endDate) },
        deletedAt: null,
      },
      orderBy: [{ productionDate: "asc" }, { animalId: "asc" }, { session: "asc" }],
      select: {
        id: true,
        animalId: true,
        productionDate: true,
        session: true,
        quantityLitres: true,
        createdAt: true,
        submittedBy: { select: { fullName: true } },
        animal: { select: { id: true, animalCode: true, name: true } },
      },
    }) as (RawMilkEntry & { animalId: string; productionDate: Date; animal: { id: string; animalCode: string; name: string | null } })[];

    const daily = new Map<string, { morningCents: number; eveningCents: number; morningCount: number; eveningCount: number; entryCount: number }>();
    const byCow = new Map<string, {
      animal: MilkReportCow["animal"];
      morningCents: number; eveningCents: number; morningCount: number; eveningCount: number;
      days: Map<string, { morning: MilkEntrySummary | null; evening: MilkEntrySummary | null }>;
    }>();

    let farmMorningCents = 0;
    let farmEveningCents = 0;
    let farmMorningCount = 0;
    let farmEveningCount = 0;
    for (const row of rows) {
      const key = dateOnly(row.productionDate);
      const cents = toCents(row.quantityLitres);
      const isMorning = row.session === "MORNING";
      const day = daily.get(key) ?? { morningCents: 0, eveningCents: 0, morningCount: 0, eveningCount: 0, entryCount: 0 };
      if (isMorning) { day.morningCents += cents; day.morningCount++; farmMorningCents += cents; farmMorningCount++; }
      else { day.eveningCents += cents; day.eveningCount++; farmEveningCents += cents; farmEveningCount++; }
      day.entryCount++;
      daily.set(key, day);

      const cow = byCow.get(row.animalId) ?? {
        animal: row.animal, morningCents: 0, eveningCents: 0, morningCount: 0, eveningCount: 0,
        days: new Map<string, { morning: MilkEntrySummary | null; evening: MilkEntrySummary | null }>(),
      };
      if (isMorning) { cow.morningCents += cents; cow.morningCount++; }
      else { cow.eveningCents += cents; cow.eveningCount++; }
      const cowDay = cow.days.get(key) ?? { morning: null, evening: null };
      if (isMorning) cowDay.morning = mapEntry(row);
      else cowDay.evening = mapEntry(row);
      cow.days.set(key, cowDay);
      byCow.set(row.animalId, cow);
    }

    const dailyTotals: MilkReportDay[] = [];
    const reportStart = toPrismaProductionDate(startDate);
    const reportEnd = toPrismaProductionDate(endDate);
    for (const date = new Date(reportStart); date <= reportEnd; date.setUTCDate(date.getUTCDate() + 1)) {
      const productionDate = dateOnly(date);
      const day = daily.get(productionDate);
      dailyTotals.push({
        productionDate,
        morningLitres: day?.morningCount ? fromCents(day.morningCents) : null,
        eveningLitres: day?.eveningCount ? fromCents(day.eveningCents) : null,
        totalLitres: day?.entryCount ? fromCents(day.morningCents + day.eveningCents) : null,
        entryCount: day?.entryCount ?? 0,
      });
    }
    const cows: MilkReportCow[] = [...byCow.values()].map((cow) => {
      const days = [...cow.days.entries()].map(([productionDate, sessions]) => ({
        productionDate,
        ...sessions,
        sessionCompleteness: completeness(sessions.morning, sessions.evening),
      }));
      return {
        animal: cow.animal,
        morningLitres: cow.morningCount ? fromCents(cow.morningCents) : null,
        eveningLitres: cow.eveningCount ? fromCents(cow.eveningCents) : null,
        totalLitres: fromCents(cow.morningCents + cow.eveningCents),
        daysWithProduction: days.length,
        missingSessionCount: days.filter((day) => day.sessionCompleteness === "MORNING_MISSING" || day.sessionCompleteness === "EVENING_MISSING").length,
        days,
      };
    }).sort((left, right) => left.animal.animalCode.localeCompare(right.animal.animalCode));

    const totalCents = farmMorningCents + farmEveningCents;
    return {
      status: "ready",
      data: {
        farmName: farm.name,
        period: parsed.data.period,
        startDate,
        endDate,
        farmTotals: {
          morningLitres: farmMorningCount ? fromCents(farmMorningCents) : null,
          eveningLitres: farmEveningCount ? fromCents(farmEveningCents) : null,
          totalLitres: rows.length ? fromCents(totalCents) : null,
        },
        averageDailyLitres: daily.size ? Math.round(totalCents / daily.size) / 100 : null,
        daysWithProduction: daily.size,
        cowsRecorded: byCow.size,
        dailyTotals,
        cows,
      },
    };
  } catch {
    return { status: "unavailable" };
  }
}

/** Informational reduction signals based only on complete, active sessions in the authorized farm. */
export async function getMilkProductionReductionWarnings(
  referenceDate?: string,
): Promise<MilkQueryResult<MilkProductionReductionWarning[]>> {
  const access = await authorizeMilkRead();
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const parsedDate = milkProductionDateSchema.safeParse(referenceDate ?? getNairobiProductionDate());
  if (!parsedDate.success) return { status: "invalid-date" };

  try {
    const { farm } = access.context;
    const rows = await prisma.$queryRaw<MilkReductionDailyAggregate[]>`
      SELECT
        mp."animalId" AS "animalId",
        a."animalCode" AS "animalCode",
        a."name" AS "name",
        mp."productionDate"::text AS "productionDate",
        COALESCE(SUM(mp."quantityLitres") FILTER (WHERE mp."session" = 'MORNING'), 0)::text AS "morningLitres",
        COALESCE(SUM(mp."quantityLitres") FILTER (WHERE mp."session" = 'EVENING'), 0)::text AS "eveningLitres",
        COUNT(*) FILTER (WHERE mp."session" = 'MORNING')::int AS "morningCount",
        COUNT(*) FILTER (WHERE mp."session" = 'EVENING')::int AS "eveningCount"
      FROM milk_productions AS mp
      INNER JOIN animals AS a ON a."id" = mp."animalId" AND a."farmId" = mp."farmId"
      WHERE mp."farmId" = ${farm.id}::uuid
        AND mp."deletedAt" IS NULL
        AND mp."productionDate" <= ${toPrismaProductionDate(parsedDate.data)}::date
      GROUP BY mp."animalId", a."animalCode", a."name", mp."productionDate"
    `;
    return { status: "ready", data: calculateMilkProductionReductionWarnings(rows) };
  } catch {
    return { status: "unavailable" };
  }
}

export type CowMilkHistoryDay = {
  productionDate: string;
  morning: MilkEntrySummary | null;
  evening: MilkEntrySummary | null;
  totalLitres: number | null;
  sessionCompleteness: MilkSessionCompleteness;
};

export type CowMilkProductionHistory = {
  farmName: string;
  animal: { id: string; animalCode: string; name: string | null };
  history: CowMilkHistoryDay[];
};

export async function getAnimalMilkProductionHistory(
  animalId: string,
  fromDate?: string,
  throughDate?: string,
): Promise<MilkQueryResult<CowMilkProductionHistory>> {
  const access = await authorizeMilkRead();
  if (!access.authorized) return { status: "denied", reason: access.reason };

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(animalId)) {
    return { status: "invalid-id" };
  }
  const parsedFrom = fromDate === undefined ? undefined : milkProductionDateSchema.safeParse(fromDate);
  const parsedThrough = throughDate === undefined ? undefined : milkProductionDateSchema.safeParse(throughDate);
  if (parsedFrom && !parsedFrom.success || parsedThrough && !parsedThrough.success) return { status: "invalid-date" };
  const start = parsedFrom?.success ? parsedFrom.data : undefined;
  const end = parsedThrough?.success ? parsedThrough.data : undefined;
  if (start && end && start > end) return { status: "invalid-date" };

  try {
    const { farm } = access.context;
    const animal = await prisma.animal.findFirst({
      where: { id: animalId, farmId: farm.id },
      select: { id: true, animalCode: true, name: true },
    });
    if (!animal) return { status: "not-found" };

    const productions = await prisma.milkProduction.findMany({
      where: {
        farmId: farm.id,
        animalId: animal.id,
        deletedAt: null,
        ...(start || end
          ? { productionDate: { ...(start ? { gte: toPrismaProductionDate(start) } : {}), ...(end ? { lte: toPrismaProductionDate(end) } : {}) } }
          : {}),
      },
      orderBy: [{ productionDate: "desc" }, { session: "asc" }],
      select: {
        id: true,
        productionDate: true,
        session: true,
        quantityLitres: true,
        createdAt: true,
        submittedBy: { select: { fullName: true } },
      },
    });

    const days = new Map<string, { morning: MilkEntrySummary | null; evening: MilkEntrySummary | null }>();
    for (const production of productions as (RawMilkEntry & { productionDate: Date })[]) {
      const key = dateOnly(production.productionDate);
      const day = days.get(key) ?? { morning: null, evening: null };
      if (production.session === "MORNING") day.morning = mapEntry(production);
      else day.evening = mapEntry(production);
      days.set(key, day);
    }

    const history: CowMilkHistoryDay[] = [...days.entries()].map(([productionDate, day]) => ({
      productionDate,
      ...day,
      totalLitres: day.morning || day.evening
        ? fromCents((day.morning ? Math.round(day.morning.quantityLitres * 100) : 0) + (day.evening ? Math.round(day.evening.quantityLitres * 100) : 0))
        : null,
      sessionCompleteness: completeness(day.morning, day.evening),
    }));

    return { status: "ready", data: { farmName: farm.name, animal, history } };
  } catch {
    return { status: "unavailable" };
  }
}
