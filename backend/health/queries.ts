import "server-only";
import { z } from "zod";
import { authorizeFarmPermission, hasFarmPermission, type PermissionFailure } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { healthListOptionsSchema, healthRecordTypeSchema, healthTimelineSelectionSchema } from "@/backend/health/validation";
import { farmCalendarDate } from "@/backend/health/reminder-date";

export type HealthQueryResult<T> =
  | { status: "ready"; data: T }
  | { status: "denied"; reason: PermissionFailure }
  | { status: "invalid-id" }
  | { status: "invalid-input" }
  | { status: "not-found" }
  | { status: "unavailable" };

const healthFormOptionsInput = z.object({
  animalId: z.uuid().optional(),
  animalSearch: z.string().trim().max(100).optional(),
}).strict();

export type HealthOverviewData = {
  farmName: string;
  counts: { episodes: number; veterinaryVisits: number; treatments: number; administrations: number; preventiveCare: number; followUps: number; openEpisodes: number; upcomingPreventiveCare: number; dueTodayPreventiveCare: number; overduePreventiveCare: number; pendingFollowUps: number };
  reminders: { upcoming: PreventiveCareReminderSummary[]; dueToday: PreventiveCareReminderSummary[]; overdue: PreventiveCareReminderSummary[] };
  recentActivity: { id: string; kind: string; occurredAt: Date; animalId: string; animalCode: string; animalName: string | null; summary: string; episodeId?: string }[];
};

export type PreventiveCareReminderSummary = {
  id: string; dueDate: Date; status: string; updatedAt: Date; plan: { id: string; careType: string; description: string; productName: string | null; recurrenceInterval: number | null; recurrenceUnit: string | null };
  animal: { id: string; animalCode: string; name: string | null; status: string }; deletedAt: Date | null;
};
export type PreventiveCareReminderDetailData = {
  reminder: PreventiveCareReminderSummary & {
    farmId: string; animalId: string; planId: string; completedAt: Date | null; preventiveCareRecordId: string | null; supersedesReminderId: string | null;
    createdAt: Date; createdByUserId: string; deletedByUserId: string | null;
    plan: PreventiveCareReminderSummary["plan"] & { productReference: string | null; status: string; updatedAt: Date };
    completedRecord: { id: string; careType: string; administeredAt: Date; productName: string | null; productBatch: string | null; notes: string | null; deletedAt: Date | null } | null;
  };
  auditHistory: { id: string; action: string; actorUserId: string | null; actorName: string | null; createdAt: Date; details: unknown }[];
  canManage: boolean; canManagePlan: boolean; canSoftDelete: boolean;
  canScheduleNext: boolean;
};

type ReminderReadDelegate = {
  count(args: object): Promise<number>;
  findMany<T extends PreventiveCareReminderSummary>(args: object): Promise<T[]>;
  findFirst<T extends Record<string, unknown>>(args: object): Promise<T | null>;
};
const reminderReadModel = () => (prisma as unknown as { preventiveCareReminder: ReminderReadDelegate }).preventiveCareReminder;

export async function getHealthOverview(): Promise<HealthQueryResult<HealthOverviewData>> {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied", reason: access.reason };
  const { farm } = access.context;
  const now = new Date();
  try {
    const farmConfig = await prisma.farm.findUnique({ where: { id: farm.id }, select: { timezone: true } });
    const today = farmCalendarDate(now, farmConfig?.timezone || "Africa/Nairobi");
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const reminderModel = reminderReadModel();
    const baseWhere = { farmId: farm.id, deletedAt: null };
    const actionableReminderWhere = { farmId: farm.id, status: "SCHEDULED", deletedAt: null, animal: { farmId: farm.id, status: "ACTIVE" }, plan: { status: "ACTIVE" } };
    const [episodesCount, visitsCount, treatmentsCount, administrationsCount, preventiveCount, followUpsCount, openEpisodes, upcomingPreventiveCareCount, dueTodayPreventiveCareCount, overduePreventiveCare, pendingFollowUpsCount,
      episodes, visits, treatments, administrations, preventiveCare, completedFollowUps, pendingFollowUps, upcomingReminders, dueTodayReminders, overdueReminders] = await Promise.all([
      prisma.animalHealthEpisode.count({ where: baseWhere }),
      prisma.veterinaryVisit.count({ where: baseWhere }),
      prisma.healthTreatment.count({ where: baseWhere }),
      prisma.treatmentAdministration.count({ where: { ...baseWhere, treatment: { farmId: farm.id, deletedAt: null } } }),
      prisma.preventiveCareRecord.count({ where: baseWhere }),
      prisma.healthFollowUp.count({ where: baseWhere }),
      prisma.animalHealthEpisode.count({ where: { ...baseWhere, status: { in: ["OPEN", "MONITORING"] } } }),
      reminderModel.count({ where: { ...actionableReminderWhere, dueDate: { gt: todayDate } } }),
      reminderModel.count({ where: { ...actionableReminderWhere, dueDate: todayDate } }),
      reminderModel.count({ where: { ...actionableReminderWhere, dueDate: { lt: todayDate } } }),
      prisma.healthFollowUp.count({ where: { ...baseWhere, completedAt: null } }),
      prisma.animalHealthEpisode.findMany({ where: baseWhere, orderBy: [{ observedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.veterinaryVisit.findMany({ where: baseWhere, orderBy: [{ visitedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.healthTreatment.findMany({ where: baseWhere, orderBy: [{ startDate: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.treatmentAdministration.findMany({ where: { ...baseWhere, treatment: { farmId: farm.id, deletedAt: null } }, orderBy: [{ administeredAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, treatment: { select: { treatmentName: true, healthEpisodeId: true } } } }),
      prisma.preventiveCareRecord.findMany({ where: baseWhere, orderBy: [{ administeredAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.healthFollowUp.findMany({ where: { ...baseWhere, completedAt: { not: null } }, orderBy: [{ completedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, healthEpisode: { select: { id: true } } } }),
      prisma.healthFollowUp.findMany({ where: { ...baseWhere, completedAt: null }, orderBy: [{ scheduledAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, healthEpisode: { select: { id: true } } } }),
      reminderModel.findMany<PreventiveCareReminderSummary>({
        where: { ...actionableReminderWhere, dueDate: { gt: todayDate } }, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 5,
        include: { animal: { select: { id: true, animalCode: true, name: true, status: true } }, plan: { select: { id: true, careType: true, description: true, productName: true, recurrenceInterval: true, recurrenceUnit: true } } },
      }),
      reminderModel.findMany<PreventiveCareReminderSummary>({
        where: { ...actionableReminderWhere, dueDate: todayDate }, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 5,
        include: { animal: { select: { id: true, animalCode: true, name: true, status: true } }, plan: { select: { id: true, careType: true, description: true, productName: true, recurrenceInterval: true, recurrenceUnit: true } } },
      }),
      reminderModel.findMany<PreventiveCareReminderSummary>({
        where: { ...actionableReminderWhere, dueDate: { lt: todayDate } }, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 5,
        include: { animal: { select: { id: true, animalCode: true, name: true, status: true } }, plan: { select: { id: true, careType: true, description: true, productName: true, recurrenceInterval: true, recurrenceUnit: true } } },
      }),
    ]);
    const recentActivity = [
      ...episodes.map((record) => ({ id: record.id, kind: "episode", occurredAt: record.observedAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.symptoms })),
      ...visits.map((record) => ({ id: record.id, kind: "veterinary-visit", occurredAt: record.visitedAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.findings, ...(record.healthEpisodeId ? { episodeId: record.healthEpisodeId } : {}) })),
      ...treatments.map((record) => ({ id: record.id, kind: "treatment", occurredAt: record.startDate, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.treatmentName, ...(record.healthEpisodeId ? { episodeId: record.healthEpisodeId } : {}) })),
      ...administrations.map((record) => ({ id: record.id, kind: "treatment-administration", occurredAt: record.administeredAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.treatment.treatmentName, ...(record.treatment.healthEpisodeId ? { episodeId: record.treatment.healthEpisodeId } : {}) })),
      ...preventiveCare.map((record) => ({ id: record.id, kind: "preventive-care", occurredAt: record.administeredAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.productName || record.careType })),
      ...completedFollowUps.map((record) => ({ id: record.id, kind: "follow-up", occurredAt: record.completedAt ?? record.scheduledAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.observations || record.outcome || "Health follow-up", episodeId: record.healthEpisode.id })),
      ...pendingFollowUps.map((record) => ({ id: record.id, kind: "follow-up", occurredAt: record.scheduledAt, animalId: record.animal.id, animalCode: record.animal.animalCode, animalName: record.animal.name, summary: record.observations || record.outcome || "Health follow-up", episodeId: record.healthEpisode.id })),
    ].sort((left, right) => right.occurredAt.getTime() - left.occurredAt.getTime() || left.id.localeCompare(right.id)).slice(0, 12);
    return { status: "ready", data: { farmName: farm.name, counts: { episodes: episodesCount, veterinaryVisits: visitsCount, treatments: treatmentsCount, administrations: administrationsCount, preventiveCare: preventiveCount, followUps: followUpsCount, openEpisodes, upcomingPreventiveCare: upcomingPreventiveCareCount, dueTodayPreventiveCare: dueTodayPreventiveCareCount, overduePreventiveCare, pendingFollowUps: pendingFollowUpsCount }, reminders: { upcoming: upcomingReminders, dueToday: dueTodayReminders, overdue: overdueReminders }, recentActivity } };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getHealthFormOptions(input: { animalId?: unknown; animalSearch?: unknown } = {}) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  const parsed = healthFormOptionsInput.safeParse(input);
  if (!parsed.success) return { status: "invalid-input" as const };
  const { farm } = access.context;
  const { animalId, animalSearch } = parsed.data;
  try {
    const animals = await prisma.animal.findMany({
      where: { farmId: farm.id, ...(animalSearch ? { OR: [
        ...(animalId ? [{ id: animalId }] : []),
        { animalCode: { contains: animalSearch, mode: "insensitive" as const } },
        { name: { contains: animalSearch, mode: "insensitive" as const } },
        { identifiers: { some: { farmId: farm.id, validTo: null, value: { contains: animalSearch, mode: "insensitive" as const } } } },
      ] } : {}) },
      orderBy: [{ animalCode: "asc" }, { id: "asc" }],
      take: 40,
      select: { id: true, animalCode: true, name: true, status: true },
    });
    const selectedAnimal = animalId ? await prisma.animal.findFirst({ where: { id: animalId, farmId: farm.id }, select: { id: true, animalCode: true, name: true, status: true } }) : null;
    if (animalId && !selectedAnimal) return { status: "not-found" as const };
    const [episodes, treatments] = selectedAnimal ? await Promise.all([
      prisma.animalHealthEpisode.findMany({ where: { farmId: farm.id, animalId: selectedAnimal.id, deletedAt: null }, orderBy: [{ observedAt: "desc" }, { id: "desc" }], take: 50, select: { id: true, observedAt: true, symptoms: true, status: true } }),
      prisma.healthTreatment.findMany({ where: { farmId: farm.id, animalId: selectedAnimal.id, deletedAt: null }, orderBy: [{ startDate: "desc" }, { id: "desc" }], take: 50, select: { id: true, startDate: true, treatmentName: true } }),
    ]) : [[], []];
    return { status: "ready" as const, data: { animals, selectedAnimal, episodes, treatments, animalSearch: animalSearch ?? "" } };
  } catch {
    return { status: "unavailable" as const };
  }
}

type ReadContext = {
  status: "ready";
  farmId: string;
  animalId?: string;
  page: number;
  pageSize: number;
};
type ReadContextResult = ReadContext | Exclude<HealthQueryResult<never>, { status: "ready" }>;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getReadContext(input?: { animalId?: unknown; page?: unknown; pageSize?: unknown }): Promise<ReadContextResult> {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const parsed = healthListOptionsSchema.safeParse(input ?? {});
  if (!parsed.success) return { status: "invalid-input" };
  const { animalId, page, pageSize } = parsed.data;
  try {
    if (animalId) {
      const animal = await prisma.animal.findFirst({
        where: { id: animalId, farmId: access.context.farm.id },
        select: { id: true },
      });
      if (!animal) return { status: "not-found" };
    }
    return { status: "ready", farmId: access.context.farm.id, ...(animalId ? { animalId } : {}), page, pageSize };
  } catch {
    return { status: "unavailable" };
  }
}

function pagination(context: ReadContext) {
  return { skip: (context.page - 1) * context.pageSize, take: context.pageSize };
}

function recordId(value: string): boolean {
  return uuidPattern.test(value);
}

export async function getHealthEpisodeList(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.animalHealthEpisode.findMany({
      where: { farmId: context.farmId, deletedAt: null, ...(context.animalId ? { animalId: context.animalId } : {}) },
      orderBy: [{ observedAt: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        reportedBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getHealthEpisodeDetail(episodeId: string) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  if (!recordId(episodeId)) return { status: "invalid-id" as const };
  try {
    const data = await prisma.animalHealthEpisode.findFirst({
      where: { id: episodeId, farmId: access.context.farm.id, deletedAt: null },
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        reportedBy: { select: { id: true, fullName: true } },
        veterinaryVisits: { where: { farmId: access.context.farm.id, deletedAt: null }, orderBy: { visitedAt: "desc" } },
        treatments: {
          where: { farmId: access.context.farm.id, deletedAt: null },
          orderBy: { startDate: "desc" },
          include: { administrations: { where: { farmId: access.context.farm.id, deletedAt: null }, orderBy: { administeredAt: "desc" }, include: { administeredBy: { select: { id: true, fullName: true } } } } },
        },
        followUps: { where: { farmId: access.context.farm.id, deletedAt: null }, orderBy: { scheduledAt: "desc" } },
      },
    });
    return data ? { status: "ready" as const, data } : { status: "not-found" as const };
  } catch {
    return { status: "unavailable" as const };
  }
}

const correctionFields: Record<string, readonly string[]> = {
  AnimalHealthEpisode: ["observedAt", "severity", "symptoms", "observations", "status"],
  VeterinaryVisit: ["visitedAt", "providerName", "clinicName", "providerContact", "findings", "diagnosis", "recommendations"],
  HealthTreatment: ["treatmentName", "medicationName", "dosage", "route", "frequency", "startDate", "endDate", "instructions"],
  TreatmentAdministration: ["administeredAt", "dose", "notes"],
  PreventiveCareRecord: ["careType", "productName", "productBatch", "administeredAt", "nextDueAt", "notes"],
  HealthFollowUp: ["scheduledAt", "completedAt", "observations", "outcome"],
};
const correctionModels = {
  AnimalHealthEpisode: "animalHealthEpisode",
  VeterinaryVisit: "veterinaryVisit",
  HealthTreatment: "healthTreatment",
  TreatmentAdministration: "treatmentAdministration",
  PreventiveCareRecord: "preventiveCareRecord",
  HealthFollowUp: "healthFollowUp",
} as const;

export async function getHealthRecordDetail(recordTypeInput: unknown, recordIdInput: unknown) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  const parsedType = healthRecordTypeSchema.safeParse(recordTypeInput);
  if (!parsedType.success) return { status: "invalid-id" as const };
  if (typeof recordIdInput !== "string" || !recordId(recordIdInput)) return { status: "invalid-id" as const };
  const recordIdValue = recordIdInput as string;
  const recordType = parsedType.data;
  const farmId = access.context.farm.id;
  try {
    const delegate = prisma[correctionModels[recordType]] as unknown as {
      findFirst(args: { where: { id: string; farmId: string } }): Promise<(Record<string, unknown> & { animalId: string; updatedAt: Date; deletedAt: Date | null; deletedByUserId: string | null }) | null>;
    };
    const record = await delegate.findFirst({ where: { id: recordIdValue, farmId } });
    if (!record) return { status: "not-found" as const };
    const animal = await prisma.animal.findFirst({
      where: { id: record.animalId, farmId },
      select: { id: true, animalCode: true, name: true, status: true },
    });
    if (!animal) return { status: "not-found" as const };
    const audits = await prisma.auditLog.findMany({
      where: { farmId, entityType: recordType, entityId: recordIdValue, action: { in: ["HEALTH_RECORD_CORRECTED", "HEALTH_RECORD_SOFT_DELETED"] } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, action: true, actorUserId: true, createdAt: true, details: true, actor: { select: { fullName: true } } },
    });
    const values = Object.fromEntries(correctionFields[recordType].map((field) => [field, record[field] ?? null]));
    return {
      status: "ready" as const,
      data: {
        recordType,
        recordId: recordIdValue,
        animal,
        values,
        updatedAt: record.updatedAt,
        deletedAt: record.deletedAt ?? null,
        deletedByUserId: record.deletedByUserId ?? null,
        canCorrect: !record.deletedAt && hasFarmPermission(access.context.role, "health.records.correct"),
        canDelete: !record.deletedAt && hasFarmPermission(access.context.role, "health.records.delete"),
        canInitializeLegacyReminder: recordType === "PreventiveCareRecord" && !record.deletedAt && Boolean(record.nextDueAt) && animal.status === "ACTIVE" && hasFarmPermission(access.context.role, "health.reminders.legacy.initialize"),
        auditHistory: audits.map((audit) => ({
          id: audit.id,
          action: audit.action,
          actorUserId: audit.actorUserId,
          actorName: audit.actor?.fullName ?? null,
          createdAt: audit.createdAt,
          details: audit.details,
        })),
      },
    };
  } catch {
    return { status: "unavailable" as const };
  }
}

/** Read-only relationship check; future writes must repeat it in their transaction after create authorization. */
export async function verifyHealthEpisodeAnimalLink(episodeId: string, animalId: string) {
  if (!recordId(episodeId) || !recordId(animalId)) return { status: "invalid-id" as const };
  const context = await getReadContext({ animalId });
  if (context.status !== "ready") return context;
  try {
    const episode = await prisma.animalHealthEpisode.findFirst({
      where: { id: episodeId, farmId: context.farmId, animalId: context.animalId, deletedAt: null },
      select: { id: true },
    });
    return episode ? { status: "ready" as const, data: { episodeId: episode.id, animalId: context.animalId } } : { status: "not-found" as const };
  } catch {
    return { status: "unavailable" as const };
  }
}

/** Read-only relationship check; future writes must repeat it in their transaction after create authorization. */
export async function verifyTreatmentAnimalLink(treatmentId: string, animalId: string) {
  if (!recordId(treatmentId) || !recordId(animalId)) return { status: "invalid-id" as const };
  const context = await getReadContext({ animalId });
  if (context.status !== "ready") return context;
  try {
    const treatment = await prisma.healthTreatment.findFirst({
      where: { id: treatmentId, farmId: context.farmId, animalId: context.animalId, deletedAt: null },
      select: { id: true },
    });
    return treatment ? { status: "ready" as const, data: { treatmentId: treatment.id, animalId: context.animalId } } : { status: "not-found" as const };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getVeterinaryVisitHistory(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.veterinaryVisit.findMany({
      where: { farmId: context.farmId, deletedAt: null, ...(context.animalId ? { animalId: context.animalId } : {}) },
      orderBy: [{ visitedAt: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        healthEpisode: { select: { id: true, status: true, observedAt: true } },
        submittedBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getTreatmentHistory(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.healthTreatment.findMany({
      where: { farmId: context.farmId, deletedAt: null, ...(context.animalId ? { animalId: context.animalId } : {}) },
      orderBy: [{ startDate: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        healthEpisode: { select: { id: true, status: true, observedAt: true } },
        submittedBy: { select: { id: true, fullName: true } },
        administrations: { where: { farmId: context.farmId, deletedAt: null }, orderBy: { administeredAt: "desc" }, take: 20 },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getTreatmentAdministrationHistory(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.treatmentAdministration.findMany({
      where: {
        farmId: context.farmId,
        deletedAt: null,
        treatment: { farmId: context.farmId, deletedAt: null },
        ...(context.animalId ? { animalId: context.animalId } : {}),
      },
      orderBy: [{ administeredAt: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        treatment: { select: { id: true, treatmentName: true, medicationName: true, dosage: true, route: true, frequency: true } },
        administeredBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getPreventiveCareHistory(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.preventiveCareRecord.findMany({
      where: { farmId: context.farmId, deletedAt: null, ...(context.animalId ? { animalId: context.animalId } : {}) },
      orderBy: [{ administeredAt: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        submittedBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

const reminderListOptions = z.object({
  animalId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  bucket: z.enum(["upcoming", "due-today", "overdue", "history"]).default("upcoming"),
}).strict();

export async function getUpcomingPreventiveCare(options: { animalId?: unknown; page?: unknown; pageSize?: unknown; bucket?: unknown } = {}) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  const parsed = reminderListOptions.safeParse(options);
  if (!parsed.success) return { status: "invalid-input" as const };
  const farmId = access.context.farm.id;
  try {
    const animalId = parsed.data.animalId;
    if (animalId) {
      const animal = await prisma.animal.findFirst({ where: { id: animalId, farmId }, select: { id: true } });
      if (!animal) return { status: "not-found" as const };
    }
    const farm = await prisma.farm.findUnique({ where: { id: farmId }, select: { timezone: true } });
    const today = farmCalendarDate(new Date(), farm?.timezone || "Africa/Nairobi");
    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const where: Record<string, unknown> = {
      farmId,
      ...(animalId ? { animalId } : {}),
      ...(parsed.data.bucket === "history" ? {} : {
        status: "SCHEDULED", deletedAt: null,
        animal: { farmId, status: "ACTIVE" }, plan: { status: "ACTIVE" },
        ...(parsed.data.bucket === "due-today" ? { dueDate: todayDate }
          : parsed.data.bucket === "overdue" ? { dueDate: { lt: todayDate } }
            : { dueDate: { gt: todayDate } }),
      }),
    };
    const data = await reminderReadModel().findMany<PreventiveCareReminderSummary & Record<string, unknown>>({
      where,
      orderBy: [{ dueDate: parsed.data.bucket === "history" ? "desc" : "asc" }, { id: "asc" }],
      skip: (parsed.data.page - 1) * parsed.data.pageSize,
      take: parsed.data.pageSize + 1,
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        plan: { select: { id: true, careType: true, description: true, productName: true, recurrenceInterval: true, recurrenceUnit: true, status: true } },
        completedRecord: { select: { id: true, careType: true, administeredAt: true, deletedAt: true } },
      },
    });
    const hasMore = data.length > parsed.data.pageSize;
    return { status: "ready" as const, data: data.slice(0, parsed.data.pageSize), page: parsed.data.page, pageSize: parsed.data.pageSize, hasMore };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getPreventiveCareReminderDetail(reminderId: unknown) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  if (typeof reminderId !== "string" || !recordId(reminderId)) return { status: "invalid-id" as const };
  try {
    const reminder = await reminderReadModel().findFirst<PreventiveCareReminderDetailData["reminder"]>({
      where: { id: reminderId, farmId: access.context.farm.id },
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        plan: true,
        completedRecord: { select: { id: true, careType: true, administeredAt: true, productName: true, productBatch: true, notes: true, deletedAt: true } },
      },
    });
    if (!reminder) return { status: "not-found" as const };
    const activeScheduledReminder = reminder.animal?.status === "ACTIVE" && reminder.plan?.status === "ACTIVE"
      ? await reminderReadModel().findFirst({ where: { farmId: access.context.farm.id, planId: reminder.planId, status: "SCHEDULED", deletedAt: null }, select: { id: true } })
      : null;
    const auditHistory = await prisma.auditLog.findMany({
      where: { farmId: access.context.farm.id, OR: [
        { entityType: "PreventiveCareReminder", entityId: reminderId },
        { entityType: "PreventiveCarePlan", entityId: reminder.planId },
      ] },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, action: true, actorUserId: true, createdAt: true, details: true, actor: { select: { fullName: true } } },
    });
    return { status: "ready" as const, data: {
      reminder,
      auditHistory: auditHistory.map((entry) => ({ id: entry.id, action: entry.action, actorUserId: entry.actorUserId, actorName: entry.actor?.fullName ?? null, createdAt: entry.createdAt, details: entry.details })),
      canManage: reminder.status === "SCHEDULED" && !reminder.deletedAt && reminder.animal?.status === "ACTIVE" && reminder.plan?.status === "ACTIVE" && hasFarmPermission(access.context.role, "health.reminders.manage"),
      canManagePlan: reminder.animal?.status === "ACTIVE" && hasFarmPermission(access.context.role, "health.reminders.manage"),
      canScheduleNext: reminder.animal?.status === "ACTIVE" && reminder.plan?.status === "ACTIVE" && !activeScheduledReminder && hasFarmPermission(access.context.role, "health.reminders.manage"),
      canSoftDelete: !reminder.deletedAt && hasFarmPermission(access.context.role, "health.records.delete"),
    } };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getHealthFollowUpSchedule(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.healthFollowUp.findMany({
      where: {
        farmId: context.farmId,
        deletedAt: null,
        completedAt: null,
        ...(context.animalId ? { animalId: context.animalId } : {}),
      },
      orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        healthEpisode: { select: { id: true, status: true, observedAt: true } },
        submittedBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getHealthFollowUpHistory(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.healthFollowUp.findMany({
      where: { farmId: context.farmId, deletedAt: null, ...(context.animalId ? { animalId: context.animalId } : {}) },
      orderBy: [{ scheduledAt: "desc" }, { id: "desc" }],
      ...pagination(context),
      include: {
        animal: { select: { id: true, animalCode: true, name: true, status: true } },
        healthEpisode: { select: { id: true, status: true, observedAt: true } },
        submittedBy: { select: { id: true, fullName: true } },
      },
    });
    return { status: "ready" as const, data };
  } catch {
    return { status: "unavailable" as const };
  }
}

export async function getAnimalHealthTimeline(animalId: string, options: { page?: unknown; pageSize?: unknown } = {}) {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied" as const, reason: access.reason };
  const parsed = healthTimelineSelectionSchema.safeParse({ animalId, ...options });
  if (!parsed.success) return { status: "invalid-input" as const };
  const context = { farmId: access.context.farm.id, animalId: parsed.data.animalId, page: parsed.data.page, pageSize: parsed.data.pageSize };
  try {
    const animal = await prisma.animal.findFirst({
      where: { id: context.animalId, farmId: context.farmId },
      select: { id: true },
    });
    if (!animal) return { status: "not-found" as const };
    // No single source can contribute more than this many entries to the global page.
    const candidateTake = context.page * context.pageSize + 1;
    const [episodes, visits, treatments, administrations, preventiveCare, completedFollowUps, pendingFollowUps] = await Promise.all([
      prisma.animalHealthEpisode.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null }, orderBy: [{ observedAt: "desc" }, { id: "asc" }], take: candidateTake }),
      prisma.veterinaryVisit.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null }, orderBy: [{ visitedAt: "desc" }, { id: "asc" }], take: candidateTake }),
      prisma.healthTreatment.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null }, orderBy: [{ startDate: "desc" }, { id: "asc" }], take: candidateTake }),
      prisma.treatmentAdministration.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null, treatment: { farmId: context.farmId, deletedAt: null } }, orderBy: [{ administeredAt: "desc" }, { id: "asc" }], take: candidateTake, include: { treatment: { select: { healthEpisodeId: true } } } }),
      prisma.preventiveCareRecord.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null }, orderBy: [{ administeredAt: "desc" }, { id: "asc" }], take: candidateTake }),
      prisma.healthFollowUp.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null, completedAt: { not: null } }, orderBy: [{ completedAt: "desc" }, { id: "asc" }], take: candidateTake }),
      prisma.healthFollowUp.findMany({ where: { farmId: context.farmId, animalId: context.animalId, deletedAt: null, completedAt: null }, orderBy: [{ scheduledAt: "desc" }, { id: "asc" }], take: candidateTake }),
    ]);
    const allCandidates = [
      ...episodes.map((record) => ({ kind: "episode" as const, occurredAt: record.observedAt, record })),
      ...visits.map((record) => ({ kind: "veterinary-visit" as const, occurredAt: record.visitedAt, record })),
      ...treatments.map((record) => ({ kind: "treatment" as const, occurredAt: record.startDate, record })),
      ...administrations.map((record) => ({ kind: "treatment-administration" as const, occurredAt: record.administeredAt, record })),
      ...preventiveCare.map((record) => ({ kind: "preventive-care" as const, occurredAt: record.administeredAt, record })),
      ...completedFollowUps.map((record) => ({ kind: "follow-up" as const, occurredAt: record.completedAt ?? record.scheduledAt, record })),
      ...pendingFollowUps.map((record) => ({ kind: "follow-up" as const, occurredAt: record.scheduledAt, record })),
    ].sort((left, right) => right.occurredAt.getTime() - left.occurredAt.getTime() || left.record.id.localeCompare(right.record.id) || left.kind.localeCompare(right.kind));
    const offset = (context.page - 1) * context.pageSize;
    const events = allCandidates.slice(offset, offset + context.pageSize);
    return { status: "ready" as const, data: { animalId: context.animalId, page: context.page, pageSize: context.pageSize, hasMore: allCandidates.length > offset + context.pageSize, events } };
  } catch {
    return { status: "unavailable" as const };
  }
}
