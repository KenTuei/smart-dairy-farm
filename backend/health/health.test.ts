/* eslint-disable @typescript-eslint/no-require-imports -- Tests load the real health query module behind isolated dependency doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Lightweight Prisma doubles record scopes and return controlled fixtures. */
import assert from "node:assert/strict";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const originalLoad = ModuleLoader._load;
const farmId = "11111111-1111-4111-8111-111111111111";
const otherFarmId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const animalId = "22222222-2222-4222-8222-222222222222";
const otherAnimalId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const foreignAnimalId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const episodeId = "33333333-3333-4333-8333-333333333333";
const treatmentId = "55555555-5555-4555-8555-555555555555";

const state: { role: "OWNER" | "OPERATOR"; allowed: boolean; calls: { model: string; args: any }[]; created: { model: string; data: any }[]; audits: any[]; failAudit: boolean; nextId: number } = {
  role: "OWNER", allowed: true, calls: [], created: [], audits: [], failAudit: false, nextId: 0,
};

const animals: any[] = [
  { id: animalId, farmId, animalCode: "JF-001", name: "Kijani", status: "SOLD" },
  { id: otherAnimalId, farmId, animalCode: "JF-002", name: "Maua", status: "ACTIVE" },
  { id: foreignAnimalId, farmId: otherFarmId, animalCode: "OTHER-1", name: null, status: "ACTIVE" },
];
const fixtureRows: Record<string, any[]> = {
  animalHealthEpisode: [{ id: episodeId, farmId, animalId, observedAt: new Date("2026-06-10T08:00:00Z"), deletedAt: null, status: "OPEN" }],
  veterinaryVisit: [{ id: "visit", farmId, animalId, healthEpisodeId: episodeId, visitedAt: new Date("2026-06-11T08:00:00Z"), deletedAt: null }],
  healthTreatment: [{ id: treatmentId, farmId, animalId, healthEpisodeId: episodeId, startDate: new Date("2026-06-11T00:00:00Z"), deletedAt: null }],
  treatmentAdministration: [{ id: "administration", farmId, animalId, treatmentId, administeredAt: new Date("2026-06-12T08:00:00Z"), deletedAt: null }],
  preventiveCareRecord: [{ id: "preventive", farmId, animalId, administeredAt: new Date("2026-06-13T08:00:00Z"), nextDueAt: new Date("2026-12-13T08:00:00Z"), deletedAt: null }],
  healthFollowUp: [{ id: "follow-up", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date("2026-06-14T08:00:00Z"), deletedAt: null }],
};

const prisma: Record<string, any> = {
  $transaction: async (callback: (transaction: any) => Promise<any>, options: any) => {
    assert.equal(options?.isolationLevel, "Serializable", "health creation uses serializable transactions");
    const createdStart = state.created.length;
    const auditStart = state.audits.length;
    const fixtureLengths = Object.fromEntries(Object.entries(fixtureRows).map(([model, rows]) => [model, rows.length]));
    try {
      return await callback(prisma);
    } catch (error) {
      state.created.splice(createdStart);
      state.audits.splice(auditStart);
      for (const [model, length] of Object.entries(fixtureLengths)) fixtureRows[model].splice(length);
      throw error;
    }
  },
  auditLog: {
    create: async ({ data }: any) => {
      if (state.failAudit) throw new Error("simulated audit outage");
      state.audits.push(data);
      return data;
    },
  },
  animal: {
    findFirst: async ({ where }: any) => {
      state.calls.push({ model: "animal", args: { where } });
      return animals.find((animal) => animal.id === where.id && animal.farmId === where.farmId) ?? null;
    },
    findMany: async (args: any) => {
      state.calls.push({ model: "animal", args });
      assert.equal(args.where.farmId, farmId, "animal selector is scoped to the authenticated farm");
      let rows = animals.filter((animal) => animal.farmId === args.where.farmId && (!args.where.id || animal.id === args.where.id));
      if (args.where.OR) rows = rows.filter((animal) => args.where.OR.some((condition: any) => {
        const field = Object.keys(condition)[0];
        const value = field === "identifiers" ? "" : animal[field];
        return typeof condition[field] === "string" ? value === condition[field]
          : typeof value === "string" && value.toLowerCase().includes(condition[field].contains.toLowerCase());
      }));
      return rows.slice(0, args.take);
    },
  },
};
for (const model of Object.keys(fixtureRows)) {
  prisma[model] = {
    count: async ({ where }: any) => {
      state.calls.push({ model: `${model}.count`, args: { where } });
      return fixtureRows[model].filter((row) => row.farmId === where.farmId && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === null) &&
        (!where.animalId || row.animalId === where.animalId) && (!Object.hasOwn(where, "completedAt") || (where.completedAt === null ? row.completedAt == null : row.completedAt != null)) &&
        (!where.scheduledAt?.gte || row.scheduledAt >= where.scheduledAt.gte) &&
        (!where.status || where.status.in.includes(row.status))).length;
    },
    create: async ({ data }: any) => {
      const row = { id: `created-${++state.nextId}`, ...data, createdAt: new Date(), deletedAt: null };
      state.created.push({ model, data: row });
      fixtureRows[model].push(row);
      return { id: row.id };
    },
    findMany: async (args: any) => {
      state.calls.push({ model, args });
      assert.equal(args.where.farmId, farmId, `${model} list is scoped to the authenticated farm`);
      assert.equal(args.where.deletedAt, null, `${model} list excludes soft-deleted rows`);
      const rows = fixtureRows[model]
        .filter((row) => row.farmId === args.where.farmId && row.deletedAt === null && (!args.where.animalId || row.animalId === args.where.animalId) &&
          (!Object.hasOwn(args.where, "completedAt") || (args.where.completedAt === null ? row.completedAt == null : args.where.completedAt.not === null && row.completedAt != null)))
        .sort((left, right) => {
          for (const order of (Array.isArray(args.orderBy) ? args.orderBy : args.orderBy ? [args.orderBy] : [])) {
            const [field, direction] = Object.entries(order)[0] as [string, "asc" | "desc"];
            const a = left[field] instanceof Date ? left[field].getTime() : left[field];
            const b = right[field] instanceof Date ? right[field].getTime() : right[field];
            if (a < b) return direction === "asc" ? -1 : 1;
            if (a > b) return direction === "asc" ? 1 : -1;
          }
          return 0;
        });
      const skip = args.skip ?? 0;
      return rows.slice(skip, args.take === undefined ? undefined : skip + args.take).map((row) => ({
        ...row,
        ...(args.include?.animal ? { animal: animals.find((animal) => animal.id === row.animalId && animal.farmId === row.farmId) } : {}),
        ...(args.include?.treatment ? { treatment: fixtureRows.healthTreatment.find((treatment) => treatment.id === row.treatmentId) ?? { treatmentName: "Treatment" } } : {}),
        ...(args.include?.healthEpisode ? { healthEpisode: fixtureRows.animalHealthEpisode.find((episode) => episode.id === row.healthEpisodeId) ?? { id: row.healthEpisodeId } } : {}),
      }));
    },
    findFirst: async (args: any) => {
      const { where } = args;
      state.calls.push({ model, args });
      return fixtureRows[model].find((row) => row.id === where.id && row.farmId === where.farmId &&
        (!where.animalId || row.animalId === where.animalId) && row.deletedAt === null) ?? null;
    },
  };
}

ModuleLoader._load = function (request, parent, isMain, options) {
  if (request === "server-only") return {};
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "@prisma/client") return { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" } } };
  if (request === "next/cache") return { revalidatePath: () => undefined };
  if (request === "@/backend/auth/authorization") {
    return {
      authorizeFarmPermission: async (permission: string) => {
        assert.ok(permission === "health.read" || permission === "health.records.create", "health operations use centralized read/create permissions");
        return state.allowed
          ? { authorized: true, context: { farm: { id: farmId, name: "JTUEI FARM" }, user: { id: "user", fullName: "Operator", email: "private@example.test" }, role: state.role } }
          : { authorized: false, reason: "anonymous" };
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain, options);
};

export async function runHealthTests() {
  const validation = require("@/backend/health/validation");
  const queries = require("@/backend/health/queries");
  const episodeBase = { animalId, observedAt: "2026-06-10T08:00:00Z", symptoms: "Reduced appetite", severity: "MODERATE" };
  assert.equal(validation.animalHealthEpisodeSchema.safeParse(episodeBase).success, true);
  assert.equal(validation.animalHealthEpisodeSchema.safeParse({}).success, false, "episode required fields cannot be omitted");
  assert.equal(validation.animalHealthEpisodeSchema.safeParse({ ...episodeBase, animalId: "bad" }).success, false);
  assert.equal(validation.animalHealthEpisodeSchema.safeParse({ ...episodeBase, observedAt: "2026-06-10T08:00:00" }).success, false);
  assert.equal(validation.animalHealthEpisodeSchema.safeParse({ ...episodeBase, severity: "EXTREME" }).success, false);
  assert.equal(validation.animalHealthEpisodeSchema.safeParse({ ...episodeBase, farmId, userId: "forged" }).success, false, "client farm and user IDs are rejected");

  const visitBase = { animalId, healthEpisodeId: episodeId, visitedAt: "2026-06-11T09:30:00+03:00", providerName: "Dr. Vet", findings: "Examined" };
  assert.equal(validation.veterinaryVisitSchema.safeParse(visitBase).success, true);
  assert.equal(validation.veterinaryVisitSchema.safeParse({}).success, false, "visit required fields cannot be omitted");
  assert.equal(validation.veterinaryVisitSchema.safeParse({ ...visitBase, healthEpisodeId: "invalid" }).success, false);
  assert.equal(validation.veterinaryVisitSchema.safeParse({ ...visitBase, findings: "" }).success, false);

  const treatmentBase = { animalId, treatmentName: "Supportive care", startDate: "2026-06-10" };
  assert.equal(validation.healthTreatmentSchema.safeParse(treatmentBase).success, true);
  assert.equal(validation.healthTreatmentSchema.safeParse({}).success, false, "treatment required fields cannot be omitted");
  assert.equal(validation.healthTreatmentSchema.safeParse({ ...treatmentBase, endDate: "2026-06-09" }).success, false, "end date cannot precede start date");
  assert.equal(validation.healthTreatmentSchema.safeParse({ ...treatmentBase, dosage: "2 ml" }).success, false, "medication details require a medication name");
  assert.equal(validation.healthTreatmentSchema.safeParse({ ...treatmentBase, medicationName: "Medicine", dosage: "2 ml" }).success, true, "medication details are optional after naming medication");
  assert.equal(validation.healthTreatmentSchema.safeParse({ ...treatmentBase, medicationName: "Medicine", dosage: "-2 ml" }).success, false, "negative dosage is rejected");

  const administrationBase = { animalId, treatmentId: episodeId, administeredAt: "2026-06-12T08:00:00Z", dose: "1 dose" };
  assert.equal(validation.treatmentAdministrationSchema.safeParse(administrationBase).success, true);
  assert.equal(validation.treatmentAdministrationSchema.safeParse({}).success, false, "administration required fields cannot be omitted");
  assert.equal(validation.treatmentAdministrationSchema.safeParse({ ...administrationBase, treatmentId: "bad" }).success, false);
  assert.equal(validation.treatmentAdministrationSchema.safeParse({ ...administrationBase, administeredAt: "2026-06-12" }).success, false);
  assert.equal(validation.treatmentAdministrationSchema.safeParse({ ...administrationBase, dose: "-1 ml" }).success, false);

  const preventiveBase = { animalId, careType: "VACCINATION", administeredAt: "2026-06-10T08:00:00Z", nextDueAt: "2026-12-10T08:00:00Z" };
  assert.equal(validation.preventiveCareRecordSchema.safeParse(preventiveBase).success, true);
  assert.equal(validation.preventiveCareRecordSchema.safeParse({}).success, false, "preventive-care required fields cannot be omitted");
  assert.equal(validation.preventiveCareRecordSchema.safeParse({ ...preventiveBase, nextDueAt: "2026-06-09T08:00:00Z" }).success, false);
  assert.equal(validation.preventiveCareRecordSchema.safeParse({ ...preventiveBase, careType: "MEDICINE" }).success, false);

  const followUpBase = { animalId, healthEpisodeId: episodeId, scheduledAt: "2026-06-15T08:00:00Z" };
  assert.equal(validation.healthFollowUpSchema.safeParse(followUpBase).success, true);
  assert.equal(validation.healthFollowUpSchema.safeParse({}).success, false, "follow-up required fields cannot be omitted");
  assert.equal(validation.healthFollowUpSchema.safeParse({ ...followUpBase, outcome: "RECOVERED" }).success, false, "an outcome requires completion time");
  assert.equal(validation.healthFollowUpSchema.safeParse({ ...followUpBase, completedAt: "2026-06-15T08:30:00Z", outcome: "RECOVERED" }).success, true);
  assert.equal(validation.healthFollowUpSchema.safeParse({ ...followUpBase, outcome: "DIAGNOSED" }).success, false);
  assert.equal(validation.healthListOptionsSchema.safeParse({ page: 0 }).success, false);
  assert.equal(validation.healthListOptionsSchema.safeParse({ farmId }).success, false);

  state.calls = [];
  state.role = "OWNER";
  for (const query of [
    () => queries.getHealthEpisodeList({ animalId, page: 1 }),
    () => queries.getVeterinaryVisitHistory({ animalId }),
    () => queries.getTreatmentHistory({ animalId }),
    () => queries.getTreatmentAdministrationHistory({ animalId }),
    () => queries.getPreventiveCareHistory({ animalId }),
    () => queries.getUpcomingPreventiveCare({ animalId }),
    () => queries.getHealthFollowUpSchedule({ animalId }),
    () => queries.getHealthFollowUpHistory({ animalId }),
    () => queries.getAnimalHealthTimeline(animalId),
  ]) {
    const result = await query();
    assert.equal(result.status, "ready");
  }
  assert.ok(state.calls.some((call) => call.model === "treatmentAdministration" && call.args.where.treatment?.deletedAt === null), "administration reads exclude administrations of deleted treatments");
  assert.ok(state.calls.some((call) => call.model === "healthFollowUp" && call.args.where.completedAt === null), "follow-up schedule selects pending follow-ups");
  const episodeListCall = state.calls.find((call) => call.model === "animalHealthEpisode" && call.args.where.animalId === animalId);
  assert.equal(episodeListCall?.args.where.farmId, farmId);
  assert.equal(episodeListCall?.args.where.deletedAt, null);
  assert.equal(state.calls.some((call) => call.model === "animal" && call.args.where.status), false, "inactive animals remain readable in health history");

  const sourceTimestampField: Record<string, string> = {
    animalHealthEpisode: "observedAt", veterinaryVisit: "visitedAt", healthTreatment: "startDate",
    treatmentAdministration: "administeredAt", preventiveCareRecord: "administeredAt", healthFollowUp: "scheduledAt",
  };
  const savedFixtureRows = Object.fromEntries(Object.entries(fixtureRows).map(([model, rows]) => [model, [...rows]]));
  const timelineExpected: { id: string; kind: string; occurredAt: Date }[] = [];
  for (const model of Object.keys(sourceTimestampField)) fixtureRows[model] = [];
  for (let index = 0; index < 18; index += 1) {
    const model = Object.keys(sourceTimestampField)[index % 6];
    const id = `timeline-${String(index).padStart(2, "0")}`;
    const occurredAt = new Date(Date.UTC(2026, 5, 20 - Math.floor(index / 2), 8));
    const row = { id, farmId, animalId, deletedAt: null, [sourceTimestampField[model]]: occurredAt };
    fixtureRows[model].push(row);
    timelineExpected.push({ id, kind: ({ animalHealthEpisode: "episode", veterinaryVisit: "veterinary-visit", healthTreatment: "treatment", treatmentAdministration: "treatment-administration", preventiveCareRecord: "preventive-care", healthFollowUp: "follow-up" } as Record<string, string>)[model], occurredAt });
  }
  const expectedTimeline = [...timelineExpected].sort((left, right) => right.occurredAt.getTime() - left.occurredAt.getTime() || left.id.localeCompare(right.id) || left.kind.localeCompare(right.kind));
  const timelinePages = [];
  for (const page of [1, 2, 3]) {
    state.calls = [];
    const result = await queries.getAnimalHealthTimeline(animalId, { page, pageSize: 4 });
    assert.equal(result.status, "ready");
    if (result.status !== "ready") continue;
    assert.equal(result.data.events.length, 4);
    assert.deepEqual(result.data.events.map((event: any) => event.record.id), expectedTimeline.slice((page - 1) * 4, page * 4).map((event) => event.id), `page ${page} is globally chronological with stable equal-time ordering`);
    assert.ok(state.calls.filter((call) => call.model !== "animal").every((call) => call.args.take === page * 4 + 1 && call.args.skip === undefined), "each source fetches a bounded candidate prefix without per-source offset");
    timelinePages.push(result.data.events);
  }
  const pageIds = timelinePages.flat().map((event: any) => event.record.id);
  assert.equal(new Set(pageIds).size, pageIds.length, "timeline pages do not overlap");
  assert.deepEqual(pageIds, expectedTimeline.slice(0, 12).map((event) => event.id), "timeline pages include every expected event once");
  assert.equal((await queries.getAnimalHealthTimeline(animalId, { page: 11, pageSize: 4 })).status, "invalid-input", "excessive page numbers are rejected");
  assert.equal((await queries.getAnimalHealthTimeline(animalId, { page: 1, pageSize: 51 })).status, "invalid-input", "excessive candidate loads are rejected");
  assert.equal((await queries.getAnimalHealthTimeline(animalId, { page: 0, pageSize: 4 })).status, "invalid-input", "invalid pages are rejected");
  for (const [model, rows] of Object.entries(savedFixtureRows)) fixtureRows[model] = rows;

  fixtureRows.healthFollowUp.push(
    { id: "completed-follow-up-later", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date("2026-06-01T08:00:00Z"), completedAt: new Date("2026-06-30T10:00:00Z"), deletedAt: null },
    { id: "completed-follow-up-earlier", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date("2026-06-29T08:00:00Z"), completedAt: new Date("2026-06-28T10:00:00Z"), deletedAt: null },
  );
  const completedTimeline = await queries.getAnimalHealthTimeline(animalId, { page: 1, pageSize: 50 });
  assert.equal(completedTimeline.status, "ready");
  if (completedTimeline.status === "ready") {
    const completedEvents = completedTimeline.data.events.filter((event: any) => event.kind === "follow-up");
    assert.equal(completedEvents[0].record.id, "completed-follow-up-later", "completed follow-ups are ordered by completion timestamp, not scheduled timestamp");
    assert.equal(completedEvents[0].occurredAt.toISOString(), "2026-06-30T10:00:00.000Z", "completed follow-up timeline event uses completedAt");
    assert.equal(completedEvents[1].record.id, "completed-follow-up-earlier");
    assert.equal(completedEvents[1].occurredAt.toISOString(), "2026-06-28T10:00:00.000Z");
  }

  state.role = "OPERATOR";
  const now = Date.now();
  fixtureRows.healthFollowUp.push(
    { id: "overdue-incomplete-follow-up", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date(now - 24 * 60 * 60 * 1000), completedAt: null, deletedAt: null },
    { id: "future-incomplete-follow-up", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date(now + 24 * 60 * 60 * 1000), completedAt: null, deletedAt: null },
    { id: "completed-follow-up-count-excluded", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date(now + 24 * 60 * 60 * 1000), completedAt: new Date(now), deletedAt: null },
    { id: "deleted-incomplete-follow-up-count-excluded", farmId, animalId, healthEpisodeId: episodeId, scheduledAt: new Date(now + 24 * 60 * 60 * 1000), completedAt: null, deletedAt: new Date() },
  );
  fixtureRows.animalHealthEpisode.push(
    { id: "selector-other-animal-episode", farmId, animalId: otherAnimalId, observedAt: new Date(), symptoms: "Other animal", deletedAt: null },
    { id: "selector-foreign-farm-episode", farmId: otherFarmId, animalId, observedAt: new Date(), symptoms: "Other farm", deletedAt: null },
    { id: "selector-deleted-episode", farmId, animalId, observedAt: new Date(), symptoms: "Deleted", deletedAt: new Date() },
  );
  fixtureRows.healthTreatment.push(
    { id: "selector-other-animal-treatment", farmId, animalId: otherAnimalId, startDate: new Date(), treatmentName: "Other animal", deletedAt: null },
    { id: "selector-foreign-farm-treatment", farmId: otherFarmId, animalId, startDate: new Date(), treatmentName: "Other farm", deletedAt: null },
    { id: "selector-deleted-treatment", farmId, animalId, startDate: new Date(), treatmentName: "Deleted", deletedAt: new Date() },
  );
  const overviewReference = Date.now() + 10 * 24 * 60 * 60 * 1_000;
  for (let index = 0; index < 10; index += 1) {
    fixtureRows.animalHealthEpisode.push({
      id: `overview-episode-${String(index).padStart(2, "0")}`,
      farmId,
      animalId,
      observedAt: new Date(overviewReference - index * 2_000),
      symptoms: `Recent episode ${index}`,
      deletedAt: null,
    });
  }
  for (const [id, secondsAgo] of [["overview-visit-00", 1], ["overview-visit-01", 3], ["overview-visit-02", 25]] as const) {
    fixtureRows.veterinaryVisit.push({ id, farmId, animalId, visitedAt: new Date(overviewReference - secondsAgo * 1_000), findings: id, deletedAt: null });
  }
  const overview = await queries.getHealthOverview();
  assert.equal(overview.status, "ready", "OPERATOR can read the health overview");
  if (overview.status === "ready") {
    assert.ok(overview.data.counts.episodes >= 1, "overview counts actual records");
    assert.equal(overview.data.counts.pendingFollowUps, 3, "overdue and future incomplete follow-ups count; completed and soft-deleted follow-ups do not");
    assert.deepEqual(overview.data.recentActivity.map((event: any) => event.id), [
      "overview-episode-00", "overview-visit-00", "overview-episode-01", "overview-visit-01",
      "overview-episode-02", "overview-episode-03", "overview-episode-04", "overview-episode-05",
      "overview-episode-06", "overview-episode-07", "overview-episode-08", "overview-episode-09",
    ], "the merged overview contains the true newest 12 when one source contributes more than eight entries");
  }
  const selector = await queries.getHealthFormOptions({ animalSearch: "JF", animalId });
  assert.equal(selector.status, "ready", "OPERATOR can load scoped health form options");
  if (selector.status === "ready") {
    assert.equal(selector.data.selectedAnimal?.id, animalId);
    assert.ok(selector.data.episodes.every((episode: any) => fixtureRows.animalHealthEpisode.some((row) => row.id === episode.id && row.farmId === farmId && row.animalId === animalId && row.deletedAt === null)), "episode options belong to the selected farm and animal and are not deleted");
    assert.ok(selector.data.treatments.every((treatment: any) => fixtureRows.healthTreatment.some((row) => row.id === treatment.id && row.farmId === farmId && row.animalId === animalId && row.deletedAt === null)), "treatment options belong to the selected farm and animal and are not deleted");
  }
  const episodeOptionsCall = state.calls.filter((call) => call.model === "animalHealthEpisode" && call.args.select?.symptoms).at(-1);
  const treatmentOptionsCall = state.calls.filter((call) => call.model === "healthTreatment" && call.args.select?.treatmentName).at(-1);
  assert.equal(episodeOptionsCall?.args.where.farmId, farmId);
  assert.equal(episodeOptionsCall?.args.where.animalId, animalId);
  assert.equal(episodeOptionsCall?.args.where.deletedAt, null);
  assert.equal(treatmentOptionsCall?.args.where.farmId, farmId);
  assert.equal(treatmentOptionsCall?.args.where.animalId, animalId);
  assert.equal(treatmentOptionsCall?.args.where.deletedAt, null);
  assert.equal((await queries.getHealthFormOptions({ animalId: foreignAnimalId })).status, "not-found", "foreign-farm animals are not exposed as form options");
  assert.equal((await queries.getHealthEpisodeList()).status, "ready", "OPERATOR can read farm health records");
  assert.equal((await queries.getHealthEpisodeList({ animalId: foreignAnimalId })).status, "not-found", "foreign animals are not exposed");
  assert.equal((await queries.getHealthEpisodeDetail(episodeId)).status, "ready");
  const detailCall = state.calls.find((call) => call.model === "animalHealthEpisode" && call.args.where.id === episodeId);
  assert.equal(detailCall?.args.where.farmId, farmId, "episode detail uses the authenticated farm instead of an input farm ID");
  assert.deepEqual(detailCall?.args.include.reportedBy.select, { id: true, fullName: true }, "episode reporter details are limited to display-safe identity fields");
  assert.equal(detailCall?.args.include.veterinaryVisits.where.deletedAt, null);
  assert.equal(detailCall?.args.include.veterinaryVisits.where.farmId, farmId);
  assert.equal(detailCall?.args.include.treatments.where.deletedAt, null);
  assert.equal(detailCall?.args.include.treatments.where.farmId, farmId);
  assert.equal(detailCall?.args.include.treatments.include.administrations.where.farmId, farmId);
  assert.equal(detailCall?.args.include.treatments.include.administrations.where.deletedAt, null);
  assert.deepEqual(detailCall?.args.include.treatments.include.administrations.include.administeredBy.select, { id: true, fullName: true }, "administration user details are limited to display-safe identity fields");
  assert.equal(detailCall?.args.include.followUps.where.farmId, farmId);
  assert.equal(detailCall?.args.include.followUps.where.deletedAt, null);
  assert.equal((await queries.getHealthEpisodeDetail("invalid-id")).status, "invalid-id");
  assert.equal((await queries.verifyHealthEpisodeAnimalLink(episodeId, animalId)).status, "ready");
  assert.equal((await queries.verifyHealthEpisodeAnimalLink(episodeId, otherAnimalId)).status, "not-found", "episode links cannot cross animals in one farm");
  assert.equal((await queries.verifyHealthEpisodeAnimalLink(episodeId, foreignAnimalId)).status, "not-found", "episode links cannot cross farms");
  assert.equal((await queries.verifyTreatmentAnimalLink(treatmentId, animalId)).status, "ready");
  assert.equal((await queries.verifyTreatmentAnimalLink(treatmentId, otherAnimalId)).status, "not-found", "treatment links cannot cross animals in one farm");
  assert.equal((await queries.verifyTreatmentAnimalLink(treatmentId, foreignAnimalId)).status, "not-found", "treatment links cannot cross farms");
  const foreignEpisode = await queries.getHealthEpisodeDetail("44444444-4444-4444-8444-444444444444");
  assert.equal(foreignEpisode.status, "not-found", "cross-farm episode access is concealed as not found");
  assert.equal((await queries.getHealthEpisodeList({ farmId: otherFarmId })).status, "invalid-input", "browser farm identifiers are not accepted");

  const actions = require("@/backend/health/actions");
  const makeForm = (values: Record<string, string>) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(values)) form.set(key, value);
    return form;
  };
  const validActionInputs = [
    [actions.createAnimalHealthEpisode, { animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Observed symptoms" }],
    [actions.createVeterinaryVisit, { animalId, healthEpisodeId: episodeId, visitedAt: "2026-06-15T08:00:00Z", findings: "Provider findings" }],
    [actions.createHealthTreatment, { animalId, healthEpisodeId: episodeId, treatmentName: "Supportive care", startDate: "2026-06-15" }],
    [actions.createTreatmentAdministration, { animalId, treatmentId, administeredAt: "2026-06-15T08:00:00Z" }],
    [actions.createPreventiveCareRecord, { animalId, careType: "VACCINATION", administeredAt: "2026-06-15T08:00:00Z" }],
    [actions.createHealthFollowUp, { animalId, healthEpisodeId: episodeId, scheduledAt: "2026-06-16T08:00:00Z" }],
  ] as const;
  state.role = "OWNER";
  state.allowed = true;
  state.created = [];
  state.audits = [];
  for (let index = 0; index < validActionInputs.length; index += 1) {
    const [action, input] = validActionInputs[index];
    const result = await action({ success: false, message: "" }, makeForm(input));
    assert.equal(result.success, true, `OWNER can create health record type ${index + 1}: ${result.message}`);
    const created = state.created.at(-1)!;
    const audit = state.audits.at(-1)!;
    assert.equal(created.data.farmId, farmId, "farm attribution comes from authenticated context");
    assert.equal(created.data.animalId, animalId);
    assert.equal(created.data.reportedByUserId ?? created.data.submittedByUserId ?? created.data.administeredByUserId, "user", "submitter attribution comes from authenticated context");
    assert.equal(audit.farmId, farmId);
    assert.equal(audit.actorUserId, "user");
    assert.equal(audit.entityId, result.recordId);
  }
  const episodeCreation = state.created.find((entry) => entry.model === "animalHealthEpisode")!;
  assert.equal(episodeCreation.data.status, undefined, "optional status uses the database default when omitted");
  assert.equal(JSON.stringify(state.created).includes("forged"), false, "created records contain no forged attribution");

  state.role = "OPERATOR";
  const operatorResult = await actions.createPreventiveCareRecord({ success: false, message: "" }, makeForm({ animalId, careType: "DEWORMING", administeredAt: "2026-06-17T08:00:00Z" }));
  assert.equal(operatorResult.success, true, "OPERATOR can create health records");

  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId: "invalid", observedAt: "bad", symptoms: "" }))).success, false, "invalid data is rejected");
  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId: foreignAnimalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Other farm" }))).success, false, "cross-farm animal IDs are rejected");
  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Forged", farmId: otherFarmId }))).success, false, "client-supplied farm IDs are rejected");
  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Forged", userId: "other-user" }))).success, false, "client-supplied user IDs are rejected");

  fixtureRows.animalHealthEpisode.push(
    { id: "cross-animal-episode", farmId, animalId: otherAnimalId, deletedAt: null },
    { id: "foreign-farm-episode", farmId: otherFarmId, animalId, deletedAt: null },
    { id: "deleted-episode", farmId, animalId, deletedAt: new Date() },
  );
  fixtureRows.healthTreatment.push({ id: "deleted-treatment", farmId, animalId, deletedAt: new Date() });
  assert.equal((await actions.createVeterinaryVisit({ success: false, message: "" }, makeForm({ animalId, healthEpisodeId: "cross-animal-episode", visitedAt: "2026-06-15T08:00:00Z", findings: "Wrong animal" }))).success, false, "cross-animal parent links are rejected");
  assert.equal((await actions.createVeterinaryVisit({ success: false, message: "" }, makeForm({ animalId, healthEpisodeId: "foreign-farm-episode", visitedAt: "2026-06-15T08:00:00Z", findings: "Wrong farm" }))).success, false, "cross-farm parent links are rejected");
  assert.equal((await actions.createHealthTreatment({ success: false, message: "" }, makeForm({ animalId, healthEpisodeId: "deleted-episode", treatmentName: "Invalid parent", startDate: "2026-06-15" }))).success, false, "soft-deleted episode parents are rejected");
  assert.equal((await actions.createTreatmentAdministration({ success: false, message: "" }, makeForm({ animalId, treatmentId: "deleted-treatment", administeredAt: "2026-06-15T08:00:00Z" }))).success, false, "soft-deleted treatment parents are rejected");

  const createdBeforeAuditFailure = state.created.length;
  const auditCountBeforeFailure = state.audits.length;
  state.failAudit = true;
  const auditFailure = await actions.createPreventiveCareRecord({ success: false, message: "" }, makeForm({ animalId, careType: "OTHER", administeredAt: "2026-06-18T08:00:00Z" }));
  state.failAudit = false;
  assert.equal(auditFailure.success, false, "audit failure is reported as a failed write");
  assert.equal(state.created.length, createdBeforeAuditFailure, "transaction rollback removes a record when its audit cannot be written");
  assert.equal(state.audits.length, auditCountBeforeFailure);

  state.allowed = false;
  state.calls = [];
  const deniedCreate = await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Denied" }));
  assert.equal(deniedCreate.success, false, "anonymous users cannot create health records");
  assert.equal((await queries.getHealthEpisodeList()).status, "denied", "anonymous users cannot read health records");
  assert.equal(state.calls.length, 0, "denied requests do not query health or animal records");
}
