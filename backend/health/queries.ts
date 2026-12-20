import "server-only";
import { z } from "zod";
import { authorizeFarmPermission, type PermissionFailure } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { healthListOptionsSchema, healthTimelineSelectionSchema } from "@/backend/health/validation";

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
  counts: { episodes: number; veterinaryVisits: number; treatments: number; administrations: number; preventiveCare: number; followUps: number; openEpisodes: number; overduePreventiveCare: number; pendingFollowUps: number };
  recentActivity: { id: string; kind: string; occurredAt: Date; animalId: string; animalCode: string; animalName: string | null; summary: string; episodeId?: string }[];
};

export async function getHealthOverview(): Promise<HealthQueryResult<HealthOverviewData>> {
  const access = await authorizeFarmPermission("health.read");
  if (!access.authorized) return { status: "denied", reason: access.reason };
  const { farm } = access.context;
  const now = new Date();
  try {
    const baseWhere = { farmId: farm.id, deletedAt: null };
    const [episodesCount, visitsCount, treatmentsCount, administrationsCount, preventiveCount, followUpsCount, openEpisodes, overduePreventiveCare, pendingFollowUpsCount,
      episodes, visits, treatments, administrations, preventiveCare, completedFollowUps, pendingFollowUps] = await Promise.all([
      prisma.animalHealthEpisode.count({ where: baseWhere }),
      prisma.veterinaryVisit.count({ where: baseWhere }),
      prisma.healthTreatment.count({ where: baseWhere }),
      prisma.treatmentAdministration.count({ where: { ...baseWhere, treatment: { farmId: farm.id, deletedAt: null } } }),
      prisma.preventiveCareRecord.count({ where: baseWhere }),
      prisma.healthFollowUp.count({ where: baseWhere }),
      prisma.animalHealthEpisode.count({ where: { ...baseWhere, status: { in: ["OPEN", "MONITORING"] } } }),
      prisma.preventiveCareRecord.count({ where: { ...baseWhere, nextDueAt: { lte: now } } }),
      prisma.healthFollowUp.count({ where: { ...baseWhere, completedAt: null } }),
      prisma.animalHealthEpisode.findMany({ where: baseWhere, orderBy: [{ observedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.veterinaryVisit.findMany({ where: baseWhere, orderBy: [{ visitedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.healthTreatment.findMany({ where: baseWhere, orderBy: [{ startDate: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.treatmentAdministration.findMany({ where: { ...baseWhere, treatment: { farmId: farm.id, deletedAt: null } }, orderBy: [{ administeredAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, treatment: { select: { treatmentName: true, healthEpisodeId: true } } } }),
      prisma.preventiveCareRecord.findMany({ where: baseWhere, orderBy: [{ administeredAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } } } }),
      prisma.healthFollowUp.findMany({ where: { ...baseWhere, completedAt: { not: null } }, orderBy: [{ completedAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, healthEpisode: { select: { id: true } } } }),
      prisma.healthFollowUp.findMany({ where: { ...baseWhere, completedAt: null }, orderBy: [{ scheduledAt: "desc" }, { id: "desc" }], take: 12, include: { animal: { select: { id: true, animalCode: true, name: true } }, healthEpisode: { select: { id: true } } } }),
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
    return { status: "ready", data: { farmName: farm.name, counts: { episodes: episodesCount, veterinaryVisits: visitsCount, treatments: treatmentsCount, administrations: administrationsCount, preventiveCare: preventiveCount, followUps: followUpsCount, openEpisodes, overduePreventiveCare, pendingFollowUps: pendingFollowUpsCount }, recentActivity } };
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

export async function getUpcomingPreventiveCare(options?: { animalId?: unknown; page?: unknown; pageSize?: unknown }) {
  const context = await getReadContext(options);
  if (context.status !== "ready") return context;
  try {
    const data = await prisma.preventiveCareRecord.findMany({
      where: {
        farmId: context.farmId,
        deletedAt: null,
        nextDueAt: { gte: new Date() },
        ...(context.animalId ? { animalId: context.animalId } : {}),
      },
      orderBy: [{ nextDueAt: "asc" }, { id: "asc" }],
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
