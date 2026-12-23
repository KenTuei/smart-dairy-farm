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
const visitId = "44444444-4444-4444-8444-444444444444";
const treatmentId = "55555555-5555-4555-8555-555555555555";
const administrationId = "66666666-6666-4666-8666-666666666666";
const preventiveId = "77777777-7777-4777-8777-777777777777";
const followUpId = "88888888-8888-4888-8888-888888888888";

const state: { role: "OWNER" | "OPERATOR"; allowed: boolean; calls: { model: string; args: any }[]; created: { model: string; data: any }[]; audits: any[]; failAudit: boolean; nextId: number; txTail: Promise<void> } = {
  role: "OWNER", allowed: true, calls: [], created: [], audits: [], failAudit: false, nextId: 0, txTail: Promise.resolve(),
};

const animals: any[] = [
  { id: animalId, farmId, animalCode: "JF-001", name: "Kijani", status: "SOLD" },
  { id: otherAnimalId, farmId, animalCode: "JF-002", name: "Maua", status: "ACTIVE" },
  { id: foreignAnimalId, farmId: otherFarmId, animalCode: "OTHER-1", name: null, status: "ACTIVE" },
];
const fixtureRows: Record<string, any[]> = {
  animalHealthEpisode: [{ id: episodeId, farmId, animalId, reportedByUserId: "original-reporter", observedAt: new Date("2026-06-10T08:00:00Z"), severity: "MODERATE", symptoms: "Reduced appetite", observations: null, status: "OPEN", updatedAt: new Date("2026-06-10T09:00:00Z"), deletedAt: null }],
  veterinaryVisit: [{ id: visitId, farmId, animalId, healthEpisodeId: episodeId, submittedByUserId: "original-submitter", visitedAt: new Date("2026-06-11T08:00:00Z"), findings: "Examined", updatedAt: new Date("2026-06-11T09:00:00Z"), deletedAt: null }],
  healthTreatment: [{ id: treatmentId, farmId, animalId, healthEpisodeId: episodeId, submittedByUserId: "original-submitter", treatmentName: "Supportive care", medicationName: null, dosage: null, route: null, frequency: null, startDate: new Date("2026-06-11T00:00:00Z"), endDate: null, updatedAt: new Date("2026-06-11T09:00:00Z"), deletedAt: null }],
  treatmentAdministration: [{ id: administrationId, farmId, animalId, treatmentId, administeredByUserId: "original-administrator", administeredAt: new Date("2026-06-12T08:00:00Z"), dose: "1 dose", notes: null, updatedAt: new Date("2026-06-12T09:00:00Z"), deletedAt: null }],
  preventiveCareRecord: [{ id: preventiveId, farmId, animalId, submittedByUserId: "original-submitter", careType: "VACCINATION", productName: "Vaccine", productBatch: null, administeredAt: new Date("2026-06-13T08:00:00Z"), nextDueAt: new Date("2026-12-13T08:00:00Z"), notes: null, updatedAt: new Date("2026-06-13T09:00:00Z"), deletedAt: null }],
  healthFollowUp: [{ id: followUpId, farmId, animalId, healthEpisodeId: episodeId, submittedByUserId: "original-submitter", scheduledAt: new Date("2026-06-14T08:00:00Z"), completedAt: null, observations: null, outcome: null, updatedAt: new Date("2026-06-14T09:00:00Z"), deletedAt: null }],
};
const reminderRows: any[] = [];

const prisma: Record<string, any> = {
  $queryRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
    state.calls.push({ model: "animal.lock", args: { query: [...query], values } });
    if (query.join("").includes('FROM "animals"')) {
      const animal = animals.find((row) => row.id === values[0] && row.farmId === values[1]);
      return animal ? [{ id: animal.id, status: animal.status }] : [];
    }
    const record = Object.values(fixtureRows).flat().find((row) => row.id === values[0] && row.farmId === values[1]);
    return record ? [{ id: record.id }] : [];
  },
  $transaction: async (callback: (transaction: any) => Promise<any>, options: any) => {
    assert.equal(options?.isolationLevel, "Serializable", "health creation uses serializable transactions");
    let release!: () => void;
    const previous = state.txTail;
    state.txTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const createdStart = state.created.length;
    const auditStart = state.audits.length;
    const fixtureSnapshot = Object.fromEntries(Object.entries(fixtureRows).map(([model, rows]) => [model, rows.map((row) => ({ ...row }))]));
    try {
      return await callback(prisma);
    } catch (error) {
      state.created.splice(createdStart);
      state.audits.splice(auditStart);
      for (const [model, rows] of Object.entries(fixtureSnapshot)) fixtureRows[model] = rows;
      throw error;
    } finally {
      release();
    }
  },
  auditLog: {
    create: async ({ data }: any) => {
      if (state.failAudit) throw new Error("simulated audit outage");
      state.audits.push(data);
      return data;
    },
    findMany: async (args: any) => {
      const { where } = args;
      state.calls.push({ model: "auditLog.findMany", args });
      const conditions = where.OR ?? [where];
      return state.audits.filter((audit) => audit.farmId === where.farmId && conditions.some((condition: any) => audit.entityType === condition.entityType && audit.entityId === condition.entityId) && (!where.action || (typeof where.action === "string" ? audit.action === where.action : where.action.in.includes(audit.action)))).map((audit) => ({ ...audit, createdAt: audit.createdAt ?? new Date("2026-07-01T12:00:00Z"), actor: { fullName: audit.actorName ?? "Owner" } }));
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
  farm: { findUnique: async ({ where }: any) => where.id === farmId ? { timezone: "Africa/Nairobi" } : null },
};
for (const model of Object.keys(fixtureRows)) {
  prisma[model] = {
    count: async ({ where }: any) => {
      state.calls.push({ model: `${model}.count`, args: { where } });
      return fixtureRows[model].filter((row) => row.farmId === where.farmId && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === null) &&
        (!where.animalId || row.animalId === where.animalId) && (!Object.hasOwn(where, "completedAt") || (where.completedAt === null ? row.completedAt == null : row.completedAt != null)) &&
        (!where.healthEpisodeId || row.healthEpisodeId === where.healthEpisodeId) && (!where.treatmentId || row.treatmentId === where.treatmentId) &&
        (!where.scheduledAt?.gte || row.scheduledAt >= where.scheduledAt.gte) &&
        (!where.status || where.status.in.includes(row.status))).length;
    },
    create: async ({ data }: any) => {
      const row = { id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++state.nextId).padStart(12, "0")}`, ...data, createdAt: new Date(), updatedAt: new Date(), deletedAt: null };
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
        (!where.animalId || row.animalId === where.animalId) && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === where.deletedAt)) ?? null;
    },
    updateMany: async ({ where, data }: any) => {
      state.calls.push({ model: `${model}.updateMany`, args: { where, data } });
      const row = fixtureRows[model].find((candidate) => candidate.id === where.id && candidate.farmId === where.farmId && candidate.updatedAt?.getTime() === where.updatedAt?.getTime() && candidate.deletedAt === null);
      if (!row) return { count: 0 };
      Object.assign(row, data, { updatedAt: new Date() });
      return { count: 1 };
    },
  };
}
prisma.preventiveCareReminder = {
  count: async ({ where }: any) => {
    state.calls.push({ model: "preventiveCareReminder.count", args: { where } });
    return reminderRows.filter((row) => row.farmId === where.farmId && row.status === where.status && row.deletedAt === null && row.animal.status === "ACTIVE" && row.plan.status === "ACTIVE" &&
      (!where.dueDate || (where.dueDate.lt ? row.dueDate < where.dueDate.lt : where.dueDate.gt ? row.dueDate > where.dueDate.gt : row.dueDate.getTime() === where.dueDate.getTime()))).length;
  },
  findMany: async ({ where, orderBy, skip = 0, take }: any) => {
    state.calls.push({ model: "preventiveCareReminder", args: { where, orderBy, skip, take } });
    let rows = reminderRows.filter((row) => row.farmId === where.farmId && (!where.animalId || row.animalId === where.animalId) &&
      (!where.status || row.status === where.status) && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === where.deletedAt) &&
      (!where.animal || row.animal.status === where.animal.status) && (!where.plan || row.plan.status === where.plan.status) &&
      (!where.dueDate || (where.dueDate.lt ? row.dueDate < where.dueDate.lt : where.dueDate.gt ? row.dueDate > where.dueDate.gt : row.dueDate.getTime() === where.dueDate.getTime())));
    rows = rows.sort((left, right) => left.dueDate.getTime() - right.dueDate.getTime() || left.id.localeCompare(right.id));
    return rows.slice(skip, skip + take);
  },
  findFirst: async ({ where }: any) => reminderRows.find((row) => (!where.id || row.id === where.id) && row.farmId === where.farmId && (!where.planId || row.planId === where.planId) && (!where.status || row.status === where.status) && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === where.deletedAt)) ?? null,
};

ModuleLoader._load = function (request, parent, isMain, options) {
  if (request === "server-only") return {};
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "@prisma/client") return { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" } } };
  if (request === "next/cache") return { revalidatePath: () => undefined };
  if (request === "@/backend/auth/authorization") {
    return {
      hasFarmPermission: (role: string, permission: string) => role === "OWNER" && (permission === "health.records.correct" || permission === "health.records.delete"),
      authorizeFarmPermission: async (permission: string) => {
        assert.ok(permission === "health.read" || permission === "health.records.create" || permission === "health.records.correct" || permission === "health.records.delete" || permission === "health.reminders.manage", "health operations use centralized read/create/correct/delete/reminder permissions");
        return state.allowed && (permission !== "health.records.correct" || state.role === "OWNER")
          && (permission !== "health.records.delete" || state.role === "OWNER")
          ? { authorized: true, context: { farm: { id: farmId, name: "JTUEI FARM" }, user: { id: "user", fullName: "Operator", email: "private@example.test" }, role: state.role } }
          : { authorized: false, reason: state.allowed ? "permission-denied" : "anonymous" };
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
  const { farmCalendarDate } = require("@/backend/health/reminder-date") as typeof import("@/backend/health/reminder-date");
  const localToday = farmCalendarDate(new Date(), "Africa/Nairobi");
  const dueToday = new Date(`${localToday}T00:00:00.000Z`);
  const dayOffset = (days: number) => new Date(dueToday.getTime() + days * 86_400_000);
  const reminderFixture = (id: string, dueDate: Date, overrides: any = {}) => ({ id, farmId, animalId, planId: `plan-${id}`, dueDate, status: "SCHEDULED", updatedAt: new Date(), deletedAt: null, animal: { id: animalId, animalCode: "JF-001", name: "Kijani", status: "ACTIVE" }, plan: { id: `plan-${id}`, careType: "VACCINATION", description: "Test plan", productName: "Vaccine", recurrenceInterval: null, recurrenceUnit: null, status: "ACTIVE" }, ...overrides });
  reminderRows.push(
    reminderFixture("reminder-overdue", dayOffset(-1)),
    reminderFixture("reminder-today", dueToday),
    reminderFixture("reminder-upcoming", dayOffset(1)),
    reminderFixture("reminder-cancelled", dayOffset(-1), { status: "CANCELLED" }),
    reminderFixture("reminder-completed", dayOffset(-1), { status: "COMPLETED" }),
    reminderFixture("reminder-deleted", dayOffset(-1), { deletedAt: new Date() }),
    reminderFixture("reminder-inactive", dayOffset(-1), { animal: { id: animalId, animalCode: "JF-001", name: "Kijani", status: "SOLD" } }),
    reminderFixture("reminder-foreign", dayOffset(-1), { farmId: otherFarmId }),
  );
  const dueBuckets = await Promise.all([
    queries.getUpcomingPreventiveCare({ bucket: "overdue" }),
    queries.getUpcomingPreventiveCare({ bucket: "due-today" }),
    queries.getUpcomingPreventiveCare({ bucket: "upcoming" }),
  ]);
  assert.deepEqual(dueBuckets.map((result: any) => result.status), ["ready", "ready", "ready"]);
  for (const [index, result] of dueBuckets.entries()) assert.equal(result.data.length, 1, `bucket ${index} contains only its active scheduled reminder`);
  assert.deepEqual(dueBuckets.map((result: any) => result.data[0].id), ["reminder-overdue", "reminder-today", "reminder-upcoming"]);
  const historyReminders = await queries.getUpcomingPreventiveCare({ bucket: "history", pageSize: 100 });
  assert.equal(historyReminders.status, "ready");
  if (historyReminders.status === "ready") {
    assert.equal(historyReminders.data.length, 7, "history retains cancelled, completed, deleted and inactive-animal reminder records but excludes another farm");
    assert.ok(historyReminders.data.some((row: any) => row.id === "reminder-deleted"));
  }
  assert.equal((await queries.getUpcomingPreventiveCare({ bucket: "history", animalId: foreignAnimalId })).status, "not-found", "reminder history cannot cross farm boundaries");
  const planHistoryReminder = reminderFixture("99999999-9999-4999-8999-999999999999", dueToday, { planId: "plan-history-visible" });
  reminderRows.push(planHistoryReminder);
  state.audits.push(
    { id: "plan-audit-paused", farmId, entityType: "PreventiveCarePlan", entityId: planHistoryReminder.planId, action: "PREVENTIVE_CARE_PLAN_STATUS_CHANGED", actorUserId: "owner-id", actorName: "Owner Name", createdAt: new Date("2026-06-01T08:00:00Z"), details: { reason: "Animal status changed", before: { status: "ACTIVE" }, after: { status: "PAUSED" } } },
    { id: "plan-audit-resumed", farmId, entityType: "PreventiveCarePlan", entityId: planHistoryReminder.planId, action: "PREVENTIVE_CARE_PLAN_STATUS_CHANGED", actorUserId: "owner-id", actorName: "Owner Name", createdAt: new Date("2026-06-02T08:00:00Z"), details: { reason: "Owner reviewed plan", before: { status: "PAUSED" }, after: { status: "ACTIVE" } } },
    { id: "plan-audit-deactivated", farmId, entityType: "PreventiveCarePlan", entityId: planHistoryReminder.planId, action: "PREVENTIVE_CARE_PLAN_STATUS_CHANGED", actorUserId: "owner-id", actorName: "Owner Name", createdAt: new Date("2026-06-03T08:00:00Z"), details: { reason: "Plan retired", before: { status: "ACTIVE" }, after: { status: "DEACTIVATED" } } },
    { id: "foreign-plan-audit", farmId: otherFarmId, entityType: "PreventiveCarePlan", entityId: planHistoryReminder.planId, action: "PREVENTIVE_CARE_PLAN_STATUS_CHANGED", details: { reason: "Foreign farm" } },
  );
  const reminderDetail = await queries.getPreventiveCareReminderDetail(planHistoryReminder.id);
  assert.equal(reminderDetail.status, "ready");
  if (reminderDetail.status === "ready") {
    assert.deepEqual(reminderDetail.data.auditHistory.map((event: any) => event.id), ["plan-audit-paused", "plan-audit-resumed", "plan-audit-deactivated"], "pause, resume and deactivation plan events appear while foreign-farm audit events are excluded");
    assert.equal(reminderDetail.data.auditHistory[0].actorName, "Owner Name");
    assert.equal(reminderDetail.data.auditHistory[0].createdAt.toISOString(), "2026-06-01T08:00:00.000Z");
    assert.equal(reminderDetail.data.auditHistory[0].details.reason, "Animal status changed");
    assert.equal(reminderDetail.data.auditHistory[0].details.before.status, "ACTIVE");
    assert.equal(reminderDetail.data.auditHistory[0].details.after.status, "PAUSED");
    assert.equal(reminderDetail.data.auditHistory[1].details.after.status, "ACTIVE", "resume audit includes the resulting plan status");
    assert.equal(reminderDetail.data.auditHistory[2].details.after.status, "DEACTIVATED", "deactivation audit includes the resulting plan status");
  }
  const reminderDetailAuditCall = state.calls.find((call) => call.model === "auditLog.findMany" && call.args.where.OR);
  assert.equal(reminderDetailAuditCall?.args.where.farmId, farmId);
  assert.deepEqual(reminderDetailAuditCall?.args.where.OR, [
    { entityType: "PreventiveCareReminder", entityId: planHistoryReminder.id },
    { entityType: "PreventiveCarePlan", entityId: planHistoryReminder.planId },
  ], "reminder and plan audit lookups are scoped to the same farm and linked IDs");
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
  animals.find((animal) => animal.id === animalId)!.status = "ACTIVE";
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
  assert.equal(state.calls.filter((call) => call.model === "animal.lock").length >= validActionInputs.length, true, "every health create locks the farm-scoped animal row");
  assert.ok(state.calls.some((call) => call.model === "animal.lock" && call.args.query.join("").includes("FOR UPDATE")), "health writes use a database row lock compatible with lifecycle transitions");
  const episodeCreation = state.created.find((entry) => entry.model === "animalHealthEpisode")!;
  assert.equal(episodeCreation.data.status, undefined, "optional status uses the database default when omitted");
  assert.equal(JSON.stringify(state.created).includes("forged"), false, "created records contain no forged attribution");

  state.role = "OPERATOR";
  const operatorResult = await actions.createPreventiveCareRecord({ success: false, message: "" }, makeForm({ animalId, careType: "DEWORMING", administeredAt: "2026-06-17T08:00:00Z" }));
  assert.equal(operatorResult.success, true, "OPERATOR can create health records");

  const recordsBeforeInactiveChecks = state.created.length;
  for (const status of ["MISSING", "SOLD", "DECEASED", "TRANSFERRED", "CULLED"] as const) {
    animals.find((animal) => animal.id === animalId)!.status = status;
    for (const role of ["OWNER", "OPERATOR"] as const) {
      state.role = role;
      for (const [action, input] of validActionInputs) {
        const result = await action({ success: false, message: "" }, makeForm(input));
        assert.equal(result.success, false, `${role} cannot create ${input.animalId === animalId ? "health" : "invalid"} records while animal is ${status}`);
        assert.match(result.message, /active animals/i, `${status} rejection explains the active-animal requirement`);
      }
    }
  }
  assert.equal(state.created.length, recordsBeforeInactiveChecks, "none of the six workflows creates a record for an inactive animal");
  animals.find((animal) => animal.id === animalId)!.status = "DECEASED";
  state.role = "OWNER";
  const forgedAnimalStatus = await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({
    animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Forged status", status: "OPEN",
  }));
  assert.equal(forgedAnimalStatus.success, false, "browser-supplied animal status cannot override the database status");
  assert.match(forgedAnimalStatus.message, /active animals/i);
  const unknownStatusField = await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({
    animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Forged status", animalStatus: "ACTIVE",
  }));
  assert.equal(unknownStatusField.success, false, "unknown browser-supplied animal status fields are rejected by strict validation");
  animals.find((animal) => animal.id === animalId)!.status = "ACTIVE";

  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId: "invalid", observedAt: "bad", symptoms: "" }))).success, false, "invalid data is rejected");
  assert.equal((await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId: foreignAnimalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Other farm" }))).success, false, "cross-farm animal IDs are rejected");
  assert.ok(state.calls.some((call) => call.model === "animal.lock" && call.args.values[0] === foreignAnimalId && call.args.values[1] === farmId), "foreign animal IDs are checked only under the authorized farm lock");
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

  // Simulate lifecycle holding the same animal row lock, changing status, and committing before health creation proceeds.
  const healthCountBeforeRace = state.created.length;
  let announceLocked!: () => void;
  const locked = new Promise<void>((resolve) => { announceLocked = resolve; });
  let allowLifecycleCommit!: () => void;
  const commitGate = new Promise<void>((resolve) => { allowLifecycleCommit = resolve; });
  animals.find((animal) => animal.id === animalId)!.status = "ACTIVE";
  const lifecycleTransaction = prisma.$transaction(async (transaction: any) => {
    const rows = await transaction.$queryRaw`SELECT "id", "status" FROM "animals" WHERE "id" = ${animalId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    assert.equal(rows[0]?.status, "ACTIVE");
    announceLocked();
    await commitGate;
    animals.find((animal) => animal.id === animalId)!.status = "DECEASED";
  }, { isolationLevel: "Serializable" });
  await locked;
  const healthQueuedBehindLifecycle = actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({
    animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Must not be recorded after death",
  }));
  allowLifecycleCommit();
  await lifecycleTransaction;
  const racedHealthResult = await healthQueuedBehindLifecycle;
  assert.equal(racedHealthResult.success, false, "health transaction observes the committed inactive status after waiting for the row lock");
  assert.equal(state.created.length, healthCountBeforeRace, "the losing health transaction creates no record after a lifecycle transition");
  animals.find((animal) => animal.id === animalId)!.status = "ACTIVE";

  const createdBeforeAuditFailure = state.created.length;
  const auditCountBeforeFailure = state.audits.length;
  state.failAudit = true;
  const auditFailure = await actions.createPreventiveCareRecord({ success: false, message: "" }, makeForm({ animalId, careType: "OTHER", administeredAt: "2026-06-18T08:00:00Z" }));
  state.failAudit = false;
  assert.equal(auditFailure.success, false, "audit failure is reported as a failed write");
  assert.equal(state.created.length, createdBeforeAuditFailure, "transaction rollback removes a record when its audit cannot be written");
  assert.equal(state.audits.length, auditCountBeforeFailure);

  const correctionCases: { action: (previous: any, form: FormData) => Promise<any>; recordId: string; updatedAt: string; values: Record<string, string>; reporterField?: string; reporterValue?: string }[] = [
    { action: actions.correctAnimalHealthEpisode, recordId: episodeId, updatedAt: fixtureRows.animalHealthEpisode[0].updatedAt.toISOString(), values: { observedAt: "2026-06-10T11:00:00+03:00", severity: "SEVERE", symptoms: "Corrected appetite note", observations: "Observed again", status: "MONITORING", correctionReason: "Correcting initial observation" }, reporterField: "reportedByUserId", reporterValue: "original-reporter" },
    { action: actions.correctVeterinaryVisit, recordId: visitId, updatedAt: fixtureRows.veterinaryVisit[0].updatedAt.toISOString(), values: { visitedAt: "2026-06-11T12:00:00+03:00", providerName: "Dr. A", clinicName: "Farm clinic", providerContact: "Contact updated", findings: "Corrected exam findings", diagnosis: "Provider diagnosis", recommendations: "Updated recommendation", correctionReason: "Provider clarification" }, reporterField: "submittedByUserId", reporterValue: "original-submitter" },
    { action: actions.correctHealthTreatment, recordId: treatmentId, updatedAt: fixtureRows.healthTreatment[0].updatedAt.toISOString(), values: { treatmentName: "Corrected care", medicationName: "Medicine", dosage: "2 ml", route: "oral", frequency: "daily", startDate: "2026-06-11", endDate: "2026-06-18", instructions: "Updated instructions", correctionReason: "Correcting medication details" }, reporterField: "submittedByUserId", reporterValue: "original-submitter" },
    { action: actions.correctTreatmentAdministration, recordId: administrationId, updatedAt: fixtureRows.treatmentAdministration[0].updatedAt.toISOString(), values: { administeredAt: "2026-06-12T12:00:00+03:00", dose: "2 ml", notes: "Dose corrected", correctionReason: "Dose was entered incorrectly" }, reporterField: "administeredByUserId", reporterValue: "original-administrator" },
    { action: actions.correctPreventiveCareRecord, recordId: preventiveId, updatedAt: fixtureRows.preventiveCareRecord[0].updatedAt.toISOString(), values: { careType: "DEWORMING", productName: "Corrected product", productBatch: "B-2", administeredAt: "2026-06-13T12:00:00+03:00", nextDueAt: "2026-12-13T12:00:00+03:00", notes: "Corrected batch", correctionReason: "Correcting product details" }, reporterField: "submittedByUserId", reporterValue: "original-submitter" },
    { action: actions.correctHealthFollowUp, recordId: followUpId, updatedAt: fixtureRows.healthFollowUp[0].updatedAt.toISOString(), values: { scheduledAt: "2026-06-14T12:00:00+03:00", completedAt: "2026-06-14T13:00:00+03:00", observations: "Follow-up completed", outcome: "IMPROVING", correctionReason: "Correcting completion details" }, reporterField: "submittedByUserId", reporterValue: "original-submitter" },
  ];
  const correctionAuditStart = state.audits.length;
  for (const correction of correctionCases) {
    state.role = "OWNER";
    const result = await correction.action({ success: false, message: "" }, makeForm({ recordId: correction.recordId, expectedUpdatedAt: correction.updatedAt, ...correction.values }));
    assert.equal(result.success, true, `OWNER can correct ${correction.recordId}: ${result.message}`);
    const audit = state.audits.at(-1)!;
    assert.equal(audit.action, "HEALTH_RECORD_CORRECTED");
    assert.equal(audit.farmId, farmId);
    assert.equal(audit.actorUserId, "user");
    assert.equal(audit.entityId, correction.recordId);
    assert.equal(audit.details.correctionReason, correction.values.correctionReason);
    assert.ok(audit.details.before && audit.details.after, "each correction audit retains complete before and after snapshots");
    const updated = Object.values(fixtureRows).flat().find((row) => row.id === correction.recordId)!;
    assert.equal(updated[correction.reporterField!], correction.reporterValue, "the original reporter or administering user is preserved");
  }
  const firstEpisodeCorrection = state.audits.find((audit) => audit.action === "HEALTH_RECORD_CORRECTED" && audit.entityId === episodeId)!;
  assert.equal(firstEpisodeCorrection.details.before.symptoms, "Reduced appetite", "first correction audit preserves the original values");
  assert.equal(firstEpisodeCorrection.details.after.symptoms, "Corrected appetite note");

  const episodeAfterFirstCorrection = fixtureRows.animalHealthEpisode[0];
  const secondEpisodeCorrection = await actions.correctAnimalHealthEpisode({ success: false, message: "" }, makeForm({
    recordId: episodeId, expectedUpdatedAt: episodeAfterFirstCorrection.updatedAt.toISOString(), observedAt: "2026-06-10T13:00:00+03:00", severity: "MILD", symptoms: "Second correction", observations: "Second observation", status: "RECOVERED", correctionReason: "Second documented correction",
  }));
  assert.equal(secondEpisodeCorrection.success, true, "successive OWNER corrections are allowed and separately recorded");
  const episodeAudits = state.audits.filter((audit) => audit.action === "HEALTH_RECORD_CORRECTED" && audit.entityId === episodeId);
  assert.equal(episodeAudits.length, 2, "both corrections remain in append-only audit history");
  assert.equal(episodeAudits[1].details.before.symptoms, "Corrected appetite note", "the next correction preserves the immediately preceding version");

  const detail = await queries.getHealthRecordDetail("AnimalHealthEpisode", episodeId);
  assert.equal(detail.status, "ready", "correction history is available through a farm-scoped health record query");
  if (detail.status === "ready") {
    assert.equal(detail.data.canCorrect, true, "OWNER receives the correction capability from server-side policy");
    assert.equal(detail.data.canDelete, true, "OWNER receives the deletion capability from server-side policy");
    assert.equal(detail.data.auditHistory.length, 2);
    assert.equal((detail.data.auditHistory[0].details as any).before.symptoms, "Reduced appetite");
  }
  const correctionDetailCall = state.calls.find((call) => call.model === "animalHealthEpisode" && call.args.where.id === episodeId);
  assert.equal(correctionDetailCall?.args.where.farmId, farmId, "record detail and correction history are farm-scoped");

  state.role = "OPERATOR";
  const operatorCorrection = await actions.correctAnimalHealthEpisode({ success: false, message: "" }, makeForm({ recordId: episodeId, expectedUpdatedAt: fixtureRows.animalHealthEpisode[0].updatedAt.toISOString(), observedAt: "2026-06-10T14:00:00+03:00", severity: "MILD", symptoms: "Unauthorized", observations: "", status: "OPEN", correctionReason: "Should be denied" }));
  assert.equal(operatorCorrection.success, false, "OPERATOR cannot correct records by directly invoking a server action");
  const operatorDetail = await queries.getHealthRecordDetail("AnimalHealthEpisode", episodeId);
  assert.equal(operatorDetail.status, "ready");
  if (operatorDetail.status === "ready") {
    assert.equal(operatorDetail.data.canCorrect, false, "OPERATOR may inspect history but does not receive correction controls");
    assert.equal(operatorDetail.data.canDelete, false, "OPERATOR does not receive deletion controls");
  }
  assert.equal(state.audits.filter((audit) => audit.action === "HEALTH_RECORD_CORRECTED").length, correctionCases.length + 1, "denied correction creates no audit row");

  state.role = "OWNER";
  const missingReason = await actions.correctVeterinaryVisit({ success: false, message: "" }, makeForm({ recordId: visitId, expectedUpdatedAt: fixtureRows.veterinaryVisit[0].updatedAt.toISOString(), visitedAt: "2026-06-11T08:00:00Z", findings: "Corrected" }));
  assert.equal(missingReason.success, false, "correction reason is mandatory");
  const invalidCorrectedValues = await actions.correctHealthTreatment({ success: false, message: "" }, makeForm({ recordId: treatmentId, expectedUpdatedAt: fixtureRows.healthTreatment[0].updatedAt.toISOString(), treatmentName: "Bad dates", startDate: "2026-06-20", endDate: "2026-06-01", correctionReason: "Invalid correction" }));
  assert.equal(invalidCorrectedValues.success, false, "the existing treatment date validation is applied to corrections");
  const forgedCorrection = await actions.correctAnimalHealthEpisode({ success: false, message: "" }, makeForm({ recordId: episodeId, expectedUpdatedAt: fixtureRows.animalHealthEpisode[0].updatedAt.toISOString(), observedAt: "2026-06-10T14:00:00Z", severity: "MILD", symptoms: "Forged", observations: "", status: "OPEN", correctionReason: "Forged context", farmId: otherFarmId, actorUserId: "attacker" }));
  assert.equal(forgedCorrection.success, false, "strict schemas reject forged farm or actor fields");
  fixtureRows.veterinaryVisit.push({ id: "99999999-9999-4999-8999-999999999999", farmId: otherFarmId, animalId, updatedAt: new Date("2026-06-01T00:00:00Z"), deletedAt: null });
  const foreignCorrection = await actions.correctVeterinaryVisit({ success: false, message: "" }, makeForm({ recordId: "99999999-9999-4999-8999-999999999999", expectedUpdatedAt: "2026-06-01T00:00:00Z", visitedAt: "2026-06-11T08:00:00Z", findings: "Cross farm", correctionReason: "Attempt" }));
  assert.equal(foreignCorrection.success, false, "cross-farm correction is rejected");

  const episodeForAuditRollback = { ...fixtureRows.animalHealthEpisode[0] };
  state.failAudit = true;
  const correctionAuditFailure = await actions.correctAnimalHealthEpisode({ success: false, message: "" }, makeForm({ recordId: episodeId, expectedUpdatedAt: fixtureRows.animalHealthEpisode[0].updatedAt.toISOString(), observedAt: "2026-06-10T15:00:00Z", severity: "MODERATE", symptoms: "Must roll back", observations: "", status: "OPEN", correctionReason: "Test atomic rollback" }));
  state.failAudit = false;
  assert.equal(correctionAuditFailure.success, false, "audit failure is reported as failed correction");
  assert.equal(fixtureRows.animalHealthEpisode[0].symptoms, episodeForAuditRollback.symptoms, "record correction rolls back when audit persistence fails");
  assert.equal(fixtureRows.animalHealthEpisode[0].updatedAt.getTime(), episodeForAuditRollback.updatedAt.getTime());

  const concurrentRecord = fixtureRows.healthFollowUp[0];
  const sameVersion = concurrentRecord.updatedAt.toISOString();
  const followUpCorrectionsBeforeRace = state.audits.filter((audit) => audit.action === "HEALTH_RECORD_CORRECTED" && audit.entityId === followUpId).length;
  const concurrentInput = (symptoms: string) => makeForm({ recordId: followUpId, expectedUpdatedAt: sameVersion, scheduledAt: "2026-06-14T15:00:00Z", completedAt: "", observations: symptoms, outcome: "", correctionReason: symptoms });
  const concurrentCorrections = await Promise.all([
    actions.correctHealthFollowUp({ success: false, message: "" }, concurrentInput("Concurrent correction A")),
    actions.correctHealthFollowUp({ success: false, message: "" }, concurrentInput("Concurrent correction B")),
  ]);
  assert.equal(concurrentCorrections.filter((result: any) => result.success).length, 1, "a stale concurrent correction cannot overwrite the winning correction");
  assert.equal(concurrentCorrections.filter((result: any) => !result.success).length, 1);
  assert.equal(fixtureRows.healthFollowUp[0].observations, "Concurrent correction A", "the first locked correction is retained deterministically in this mock");
  assert.equal(state.audits.filter((audit) => audit.action === "HEALTH_RECORD_CORRECTED" && audit.entityId === followUpId).length, followUpCorrectionsBeforeRace + 1, "only the successful correction is audited");
  assert.ok(state.audits.length >= correctionAuditStart + correctionCases.length, "correction audit writes remain transactionally recorded");

  const deletionActions: Record<string, (previous: any, form: FormData) => Promise<any>> = {
    AnimalHealthEpisode: actions.softDeleteAnimalHealthEpisode,
    VeterinaryVisit: actions.softDeleteVeterinaryVisit,
    HealthTreatment: actions.softDeleteHealthTreatment,
    TreatmentAdministration: actions.softDeleteTreatmentAdministration,
    PreventiveCareRecord: actions.softDeletePreventiveCareRecord,
    HealthFollowUp: actions.softDeleteHealthFollowUp,
  };
  const deletionForm = (recordId: string, expectedUpdatedAt: Date | string, deletionReason = "Entered in error") => makeForm({ recordId, expectedUpdatedAt: typeof expectedUpdatedAt === "string" ? expectedUpdatedAt : expectedUpdatedAt.toISOString(), deletionReason });
  state.role = "OWNER";
  assert.equal((await actions.softDeleteAnimalHealthEpisode({ success: false, message: "" }, deletionForm(episodeId, fixtureRows.animalHealthEpisode[0].updatedAt))).message.includes("active linked"), true, "episode deletion is refused while active visits, treatments or follow-ups depend on it");
  assert.equal((await actions.softDeleteHealthTreatment({ success: false, message: "" }, deletionForm(treatmentId, fixtureRows.healthTreatment[0].updatedAt))).message.includes("active linked"), true, "treatment deletion is refused while an active administration depends on it");
  assert.equal((await actions.softDeletePreventiveCareRecord({ success: false, message: "" }, makeForm({ recordId: preventiveId, expectedUpdatedAt: fixtureRows.preventiveCareRecord[0].updatedAt.toISOString(), deletionReason: "   " }))).success, false, "whitespace-only deletion reason is rejected");
  assert.equal((await actions.softDeletePreventiveCareRecord({ success: false, message: "" }, makeForm({ recordId: preventiveId, expectedUpdatedAt: fixtureRows.preventiveCareRecord[0].updatedAt.toISOString() }))).success, false, "missing deletion reason is rejected");
  assert.equal((await actions.softDeletePreventiveCareRecord({ success: false, message: "" }, makeForm({ recordId: "invalid", expectedUpdatedAt: fixtureRows.preventiveCareRecord[0].updatedAt.toISOString(), deletionReason: "Invalid ID" }))).success, false, "invalid deletion ID is rejected");
  const staleDeletion = await actions.softDeleteVeterinaryVisit({ success: false, message: "" }, deletionForm(visitId, "2026-06-01T00:00:00Z", "Stale record"));
  assert.equal(staleDeletion.success, false, "stale deletion timestamps are rejected");
  assert.equal(fixtureRows.veterinaryVisit[0].deletedAt, null, "a stale delete request cannot change record state");
  assert.equal((await actions.softDeleteVeterinaryVisit({ success: false, message: "" }, deletionForm("99999999-9999-4999-8999-999999999999", "2026-06-01T00:00:00Z"))).success, false, "cross-farm record deletion is rejected");
  state.role = "OPERATOR";
  const operatorDeleteTargets: Record<keyof typeof deletionActions, { id: string; updatedAt: Date }> = {
    AnimalHealthEpisode: fixtureRows.animalHealthEpisode[0], VeterinaryVisit: fixtureRows.veterinaryVisit[0], HealthTreatment: fixtureRows.healthTreatment[0],
    TreatmentAdministration: fixtureRows.treatmentAdministration[0], PreventiveCareRecord: fixtureRows.preventiveCareRecord[0], HealthFollowUp: fixtureRows.healthFollowUp[0],
  };
  for (const recordType of Object.keys(deletionActions) as (keyof typeof deletionActions)[]) {
    const target = operatorDeleteTargets[recordType];
    const result = await deletionActions[recordType]({ success: false, message: "" }, deletionForm(target.id, target.updatedAt));
    assert.equal(result.success, false, `OPERATOR cannot directly invoke ${recordType} deletion`);
  }
  state.role = "OWNER";

  const preventiveBeforeAuditFailure = { ...fixtureRows.preventiveCareRecord[0] };
  state.failAudit = true;
  const deleteAuditFailure = await actions.softDeletePreventiveCareRecord({ success: false, message: "" }, deletionForm(preventiveId, preventiveBeforeAuditFailure.updatedAt, "Audit must be atomic"));
  state.failAudit = false;
  assert.equal(deleteAuditFailure.success, false, "deletion audit failure is returned as a failed operation");
  assert.equal(fixtureRows.preventiveCareRecord[0].deletedAt, null, "record remains active if the deletion audit fails");
  assert.equal(fixtureRows.preventiveCareRecord[0].updatedAt.getTime(), preventiveBeforeAuditFailure.updatedAt.getTime(), "audit failure rolls back deletion metadata");

  const recordsForDeletion = (model: string, initialId: string) => [initialId, ...state.created.filter((entry) => entry.model === model).map((entry) => entry.data.id as string)];
  const episodeRecords = recordsForDeletion("animalHealthEpisode", episodeId);
  const visitRecords = recordsForDeletion("veterinaryVisit", visitId);
  const treatmentRecords = recordsForDeletion("healthTreatment", treatmentId);
  const administrationRecords = recordsForDeletion("treatmentAdministration", administrationId);
  const followUpRecords = recordsForDeletion("healthFollowUp", followUpId);
  const preventiveRecords = recordsForDeletion("preventiveCareRecord", preventiveId);
  const followUpRecordsToDelete = new Set(followUpRecords);
  fixtureRows.healthFollowUp = fixtureRows.healthFollowUp.filter((row) => row.deletedAt !== null || followUpRecordsToDelete.has(row.id));
  const deletionCases: [keyof typeof deletionActions, string][] = [
    ...visitRecords.map((id) => ["VeterinaryVisit", id] as [keyof typeof deletionActions, string]),
    ...administrationRecords.map((id) => ["TreatmentAdministration", id] as [keyof typeof deletionActions, string]),
    ...followUpRecords.map((id) => ["HealthFollowUp", id] as [keyof typeof deletionActions, string]),
    ...treatmentRecords.map((id) => ["HealthTreatment", id] as [keyof typeof deletionActions, string]),
    ...preventiveRecords.map((id) => ["PreventiveCareRecord", id] as [keyof typeof deletionActions, string]),
    ...episodeRecords.map((id) => ["AnimalHealthEpisode", id] as [keyof typeof deletionActions, string]),
  ];
  for (const [recordType, recordId] of deletionCases) {
    const modelByType: Record<keyof typeof deletionActions, string> = { AnimalHealthEpisode: "animalHealthEpisode", VeterinaryVisit: "veterinaryVisit", HealthTreatment: "healthTreatment", TreatmentAdministration: "treatmentAdministration", PreventiveCareRecord: "preventiveCareRecord", HealthFollowUp: "healthFollowUp" };
    const model = modelByType[recordType];
    const row = fixtureRows[model].find((candidate) => candidate.id === recordId)!;
    const beforeSnapshot = Object.fromEntries((({
      AnimalHealthEpisode: ["observedAt", "severity", "symptoms", "observations", "status"],
      VeterinaryVisit: ["visitedAt", "providerName", "clinicName", "providerContact", "findings", "diagnosis", "recommendations"],
      HealthTreatment: ["treatmentName", "medicationName", "dosage", "route", "frequency", "startDate", "endDate", "instructions"],
      TreatmentAdministration: ["administeredAt", "dose", "notes"],
      PreventiveCareRecord: ["careType", "productName", "productBatch", "administeredAt", "nextDueAt", "notes"],
      HealthFollowUp: ["scheduledAt", "completedAt", "observations", "outcome"],
    } as Record<string, string[]>)[recordType]).map((field) => [field, row[field] ?? null]));
    const deletionAuditCount = state.audits.length;
    const result = await deletionActions[recordType]({ success: false, message: "" }, deletionForm(recordId, row.updatedAt));
    assert.equal(result.success, true, `OWNER can soft-delete ${recordType}: ${result.message}`);
    const audit = state.audits[deletionAuditCount];
    assert.equal(audit.action, "HEALTH_RECORD_SOFT_DELETED");
    assert.equal(audit.farmId, farmId);
    assert.equal(audit.actorUserId, "user");
    assert.equal(audit.entityType, recordType);
    assert.equal(audit.entityId, recordId);
    assert.deepEqual(audit.details.snapshot, JSON.parse(JSON.stringify(beforeSnapshot)), "deletion audit retains the complete business-field snapshot");
    assert.equal(audit.details.deletionReason, "Entered in error");
    assert.ok(row.deletedAt instanceof Date);
    assert.equal(row.deletedByUserId, "user");
    assert.equal((await deletionActions[recordType]({ success: false, message: "" }, deletionForm(recordId, row.updatedAt))).message.includes("already been deleted"), true, "repeated deletion is rejected");
  }
  assert.equal((await queries.getHealthRecordDetail("AnimalHealthEpisode", episodeId)).status, "ready", "soft-deleted records remain available in authorized historical detail");
  const deletedEpisodeHistory = await queries.getHealthRecordDetail("AnimalHealthEpisode", episodeId);
  assert.equal(deletedEpisodeHistory.status, "ready");
  if (deletedEpisodeHistory.status === "ready") {
    assert.ok(deletedEpisodeHistory.data.deletedAt instanceof Date);
    assert.equal(deletedEpisodeHistory.data.canCorrect, false);
    assert.equal(deletedEpisodeHistory.data.canDelete, false);
    assert.equal(deletedEpisodeHistory.data.auditHistory.filter((entry: any) => entry.action === "HEALTH_RECORD_CORRECTED").length, 2, "soft deletion does not erase successive correction history");
    assert.equal(deletedEpisodeHistory.data.auditHistory.at(-1).action, "HEALTH_RECORD_SOFT_DELETED");
  }
  const normalHistory = await Promise.all([
    queries.getHealthEpisodeList({ animalId }),
    queries.getVeterinaryVisitHistory({ animalId }),
    queries.getTreatmentHistory({ animalId }),
    queries.getTreatmentAdministrationHistory({ animalId }),
    queries.getPreventiveCareHistory({ animalId }),
    queries.getHealthFollowUpHistory({ animalId }),
  ]);
  const deletedIds = [episodeId, visitId, treatmentId, administrationId, preventiveId, followUpId];
  for (const [index, result] of normalHistory.entries()) {
    assert.equal(result.status, "ready");
    if (result.status === "ready") assert.equal(result.data.some((row: any) => row.id === deletedIds[index]), false, "normal lists exclude soft-deleted records");
  }
  state.role = "OPERATOR";
  const operatorDeletedDetail = await queries.getHealthRecordDetail("AnimalHealthEpisode", episodeId);
  assert.equal(operatorDeletedDetail.status, "ready", "OPERATOR retains read access to historical records");
  if (operatorDeletedDetail.status === "ready") assert.equal(operatorDeletedDetail.data.canDelete, false, "OPERATOR does not receive deletion controls");
  for (const model of Object.keys(fixtureRows)) {
    if (model === "animalHealthEpisode" || model === "veterinaryVisit" || model === "healthTreatment" || model === "treatmentAdministration" || model === "preventiveCareRecord" || model === "healthFollowUp") {
      assert.ok(fixtureRows[model].filter((row) => row.farmId === farmId && row.deletedAt === null).length < fixtureRows[model].length, `${model} soft-deleted rows are distinguishable from normal active query results`);
    }
  }

  state.allowed = false;
  state.calls = [];
  const deniedCreate = await actions.createAnimalHealthEpisode({ success: false, message: "" }, makeForm({ animalId, observedAt: "2026-06-15T08:00:00Z", symptoms: "Denied" }));
  assert.equal(deniedCreate.success, false, "anonymous users cannot create health records");
  assert.equal((await queries.getHealthEpisodeList()).status, "denied", "anonymous users cannot read health records");
  assert.equal(state.calls.length, 0, "denied requests do not query health or animal records");
}
