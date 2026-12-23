/* eslint-disable @typescript-eslint/no-require-imports -- The local runner loads server actions behind isolated dependency doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Lightweight in-memory transaction doubles model selected Prisma calls. */
import assert from "node:assert/strict";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const originalLoad = ModuleLoader._load;
const farmId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const foreignAnimalId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const careId = "33333333-3333-4333-8333-333333333333";
const userId = "44444444-4444-4444-8444-444444444444";
const state: any = { role: "OPERATOR", allowed: true, animalStatus: "ACTIVE", plans: [], reminders: [], careRecords: [], audits: [], failAudit: false, zeroReminderUpdate: false, next: 0, tail: Promise.resolve() };
const makeId = () => `90000000-0000-4000-8000-${String(++state.next).padStart(12, "0")}`;
const clone = () => structuredClone({ plans: state.plans, reminders: state.reminders, careRecords: state.careRecords, audits: state.audits, next: state.next });
const restore = (snapshot: any) => { state.plans = snapshot.plans; state.reminders = snapshot.reminders; state.careRecords = snapshot.careRecords; state.audits = snapshot.audits; state.next = snapshot.next; };
class MockPrismaError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }

const prisma: any = {
  $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = strings.join("");
    if (query.includes('FROM "animals"')) return values[0] === animalId && values[1] === farmId ? [{ id: animalId, status: state.animalStatus }] : [];
    if (query.includes('FROM "preventive_care_reminders"')) return state.reminders.some((row: any) => row.id === values[0] && row.farmId === values[1]) ? [{ id: values[0] }] : [];
    if (query.includes('FROM "preventive_care_plans"')) return state.plans.some((row: any) => row.id === values[0] && row.farmId === values[1]) ? [{ id: values[0] }] : [];
    return [];
  },
  $transaction: async (callback: (tx: any) => Promise<unknown>, options: any) => {
    assert.equal(options?.isolationLevel, "Serializable", "reminder mutations use serializable transactions");
    let release!: () => void;
    const oldTail = state.tail;
    state.tail = new Promise<void>((resolve) => { release = resolve; });
    await oldTail;
    const before = clone();
    try { return await callback(prisma); } catch (error) { restore(before); throw error; } finally { release(); }
  },
  farm: { findFirst: async ({ where }: any) => where.id === farmId ? { timezone: "Africa/Nairobi" } : null },
  animal: { findFirst: async ({ where }: any) => where.id === animalId && where.farmId === farmId ? { id: animalId, status: state.animalStatus } : null },
  preventiveCarePlan: {
    create: async ({ data }: any) => {
      if (data.sourcePreventiveCareRecordId && state.plans.some((row: any) => row.sourcePreventiveCareRecordId === data.sourcePreventiveCareRecordId && row.farmId === data.farmId)) throw new MockPrismaError("P2002");
      const row = { id: makeId(), status: "ACTIVE", createdAt: new Date(), updatedAt: new Date(), ...data };
      state.plans.push(row);
      return { id: row.id, updatedAt: row.updatedAt };
    },
    findFirst: async ({ where }: any) => state.plans.find((row: any) => row.farmId === where.farmId && (!where.id || row.id === where.id) && (!where.animalId || row.animalId === where.animalId) && (!where.sourcePreventiveCareRecordId || row.sourcePreventiveCareRecordId === where.sourcePreventiveCareRecordId)) ?? null,
    updateMany: async ({ where, data }: any) => {
      const row = state.plans.find((candidate: any) => candidate.id === where.id && candidate.farmId === where.farmId && candidate.updatedAt.getTime() === where.updatedAt.getTime());
      if (!row) return { count: 0 };
      Object.assign(row, data, { updatedAt: new Date() });
      return { count: 1 };
    },
  },
  preventiveCareReminder: {
    create: async ({ data }: any) => {
      if (state.reminders.some((row: any) => row.farmId === data.farmId && row.animalId === data.animalId && row.planId === data.planId && row.status === "SCHEDULED" && !row.deletedAt)) throw new MockPrismaError("P2002");
      const row = { id: makeId(), status: "SCHEDULED", completedAt: null, preventiveCareRecordId: null, supersedesReminderId: null, deletedAt: null, deletedByUserId: null, createdAt: new Date(), updatedAt: new Date(), ...data };
      state.reminders.push(row);
      return { id: row.id };
    },
    findFirst: async ({ where, include }: any) => {
      const row = state.reminders.find((item: any) => (!where.id || item.id === where.id) && item.farmId === where.farmId && (!where.planId || item.planId === where.planId) && (!where.status || item.status === where.status) && (!Object.hasOwn(where, "deletedAt") || item.deletedAt === where.deletedAt));
      if (!row) return null;
      if (include?.plan) return { ...row, plan: state.plans.find((plan: any) => plan.id === row.planId) };
      return row;
    },
    updateMany: async ({ where, data }: any) => {
      if (state.zeroReminderUpdate) return { count: 0 };
      const row = state.reminders.find((item: any) => item.id === where.id && item.farmId === where.farmId && (!where.status || item.status === where.status) && (!Object.hasOwn(where, "deletedAt") || item.deletedAt === where.deletedAt) && (!where.updatedAt || item.updatedAt.getTime() === where.updatedAt.getTime()));
      if (!row) return { count: 0 };
      Object.assign(row, data, { updatedAt: new Date() });
      return { count: 1 };
    },
  },
  preventiveCareRecord: {
    create: async ({ data }: any) => {
      const row = { id: makeId(), ...data };
      state.careRecords.push(row);
      return { id: row.id };
    },
    findFirst: async ({ where }: any) => state.careRecords.find((row: any) => row.id === where.id && row.farmId === where.farmId && (!Object.hasOwn(where, "deletedAt") || row.deletedAt === where.deletedAt)) ?? null,
  },
  auditLog: { create: async ({ data }: any) => { if (state.failAudit) throw new Error("mock audit failure"); state.audits.push(data); return data; } },
};

ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request === "server-only") return {};
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "@prisma/client") return { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" } } };
  if (request === "next/cache") return { revalidatePath: () => undefined };
  if (request === "@/backend/auth/authorization") return {
    authorizeFarmPermission: async (permission: string) => {
      const permitted = state.allowed && ((permission !== "health.reminders.legacy.initialize" && permission !== "health.records.delete") || state.role === "OWNER");
      return permitted ? { authorized: true, context: { farm: { id: farmId, name: "Synthetic Test Farm" }, user: { id: userId, fullName: "Test User", email: "test@example.invalid" }, role: state.role } } : { authorized: false, reason: "permission-denied" };
    },
  };
  return originalLoad.call(this, request, parent, isMain, options);
};

function form(data: Record<string, string>) { const result = new FormData(); for (const [key, value] of Object.entries(data)) result.set(key, value); return result; }
function reset() { state.role = "OPERATOR"; state.allowed = true; state.animalStatus = "ACTIVE"; state.plans = []; state.reminders = []; state.careRecords = []; state.audits = []; state.failAudit = false; state.zeroReminderUpdate = false; state.next = 0; state.tail = Promise.resolve(); }

export async function runPreventiveCareReminderTests() {
  const validation = require("@/backend/health/validation");
  const actions = require("@/backend/health/reminder-actions");
  const dateMath = require("@/backend/health/reminder-date");
  assert.equal(dateMath.farmCalendarDate(new Date("2026-01-01T21:30:00Z"), "Africa/Nairobi"), "2026-01-02", "the farm calendar date respects Africa/Nairobi boundaries");
  assert.equal(dateMath.addPreventiveCareInterval(new Date("2026-01-31T06:00:00Z"), 1, "MONTHS", "Africa/Nairobi"), "2026-02-28", "monthly recurrence clamps to the last valid February date");
  assert.equal(dateMath.addPreventiveCareInterval(new Date("2024-02-29T06:00:00Z"), 1, "YEARS", "Africa/Nairobi"), "2025-02-28", "annual recurrence clamps leap day to the last valid February date");
  assert.equal(dateMath.addPreventiveCareInterval(new Date("2024-02-29T06:00:00Z"), 4, "WEEKS", "Africa/Nairobi"), "2024-03-28");
  assert.throws(() => dateMath.addPreventiveCareInterval(new Date(), 0, "DAYS", "Africa/Nairobi"), RangeError);

  const planBase = { animalId, careType: "VACCINATION", description: "Annual vaccine", initialDueDate: "2026-01-31", recurrenceInterval: "1", recurrenceUnit: "MONTHS" };
  assert.equal(validation.preventiveCarePlanSchema.safeParse(planBase).success, true);
  assert.equal(validation.preventiveCarePlanSchema.safeParse({ ...planBase, recurrenceInterval: "" }).success, false, "interval and unit must be supplied together");
  assert.equal(validation.preventiveCarePlanSchema.safeParse({ ...planBase, recurrenceInterval: "999999" }).success, false, "recurrence interval is bounded");
  assert.equal(validation.preventiveCareReminderRescheduleSchema.safeParse({ reminderId: "bad", expectedUpdatedAt: new Date().toISOString(), dueDate: "2026-06-01", reason: "Move date" }).success, false);

  reset();
  const created = await actions.createPreventiveCarePlan({ success: false, message: "" }, form(planBase));
  assert.equal(created.success, true, "OPERATOR can create a plan and initial reminder");
  const reminder = state.reminders[0];
  assert.equal(reminder.farmId, farmId);
  assert.equal(state.plans[0].createdByUserId, userId);
  assert.ok(state.audits.some((audit: any) => audit.entityId === reminder.id && audit.action === "PREVENTIVE_CARE_REMINDER_CREATED"));

  const { createPreventiveCareRecord } = require("@/backend/health/actions");
  const ordinaryCare = await createPreventiveCareRecord({ success: false, message: "" }, form({ animalId, careType: "VACCINATION", administeredAt: "2026-01-20T09:00:00+03:00", nextDueAt: "2026-02-20T09:00:00+03:00" }));
  assert.equal(ordinaryCare.success, true);
  assert.equal(reminder.status, "SCHEDULED", "an ordinary care record does not complete an unrelated reminder");

  const completedAt = "2026-01-31T09:00:00+03:00";
  const completed = await actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: reminder.id, administeredAt: completedAt, productName: "Vaccine", productBatch: "A1", notes: "Given" }));
  assert.equal(completed.success, true, completed.message);
  assert.equal(reminder.status, "COMPLETED");
  assert.equal(reminder.completedAt.toISOString(), new Date(completedAt).toISOString());
  assert.equal(state.careRecords.at(-1).submittedByUserId, userId);
  assert.equal(reminder.preventiveCareRecordId, state.careRecords.at(-1).id);
  assert.equal(state.careRecords.at(-1).nextDueAt.toISOString().slice(0, 10), "2026-02-28", "recurrence is calculated from actual care date with calendar month clamping");
  assert.equal(state.reminders.filter((row: any) => row.planId === reminder.planId && row.status === "SCHEDULED").length, 1, "completion creates exactly one next scheduled occurrence");
  assert.ok(state.audits.some((audit: any) => audit.action === "PREVENTIVE_CARE_REMINDER_COMPLETED" && audit.details.careRecordId === reminder.preventiveCareRecordId));
  assert.equal((await actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: reminder.id, administeredAt: completedAt }))).success, false, "terminal reminders cannot be completed twice");

  const next = state.reminders.find((row: any) => row.id !== reminder.id && row.status === "SCHEDULED");
  const rescheduled = await actions.reschedulePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: next.id, expectedUpdatedAt: next.updatedAt.toISOString(), dueDate: "2026-03-10", reason: "Veterinarian changed schedule" }));
  assert.equal(rescheduled.success, true);
  assert.equal(next.dueDate.toISOString().slice(0, 10), "2026-03-10");
  assert.ok(state.audits.some((audit: any) => audit.action === "PREVENTIVE_CARE_REMINDER_RESCHEDULED" && audit.details.reason === "Veterinarian changed schedule"));
  const cancelled = await actions.cancelPreventiveCareReminder({ success: false, message: "" }, form({ reminderId: next.id, expectedUpdatedAt: next.updatedAt.toISOString(), reason: "No longer required" }));
  assert.equal(cancelled.success, true);
  assert.equal(next.status, "CANCELLED");
  assert.equal((await actions.reschedulePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: next.id, expectedUpdatedAt: next.updatedAt.toISOString(), dueDate: "2026-03-11", reason: "Should reject" }))).success, false, "cancelled reminders cannot silently reopen");

  reset();
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  const pausedPlan = state.plans[0];
  const lifecycleCancelled = state.reminders[0];
  lifecycleCancelled.status = "CANCELLED";
  pausedPlan.status = "PAUSED";
  const resumed = await actions.setPreventiveCarePlanStatus({ success: false, message: "" }, form({ planId: pausedPlan.id, expectedUpdatedAt: pausedPlan.updatedAt.toISOString(), status: "ACTIVE", reason: "Animal returned to active herd; reviewed plan" }));
  assert.equal(resumed.success, true);
  assert.equal((await actions.schedulePreventiveCareOccurrence({ success: false, message: "" }, form({ planId: pausedPlan.id, dueDate: "2026-05-01", reason: "Owner/operator reviewed after recovery" }))).success, true, "a reviewed active plan can receive a new occurrence after lifecycle cancellation");
  assert.equal(lifecycleCancelled.status, "CANCELLED", "recovery never reactivates the old reminder");
  assert.equal(state.reminders.filter((row: any) => row.status === "SCHEDULED").length, 1);
  assert.equal((await actions.schedulePreventiveCareOccurrence({ success: false, message: "" }, form({ planId: pausedPlan.id, dueDate: "2026-05-02", reason: "Duplicate" }))).success, false, "the scheduled uniqueness rule is enforced for explicit occurrence creation");

  const ownerReminder = state.reminders.find((row: any) => row.status === "SCHEDULED");
  state.role = "OPERATOR";
  assert.equal((await actions.softDeletePreventiveCareReminder({ success: false, message: "" }, form({ recordId: ownerReminder.id, expectedUpdatedAt: ownerReminder.updatedAt.toISOString(), deletionReason: "Operator cannot delete" }))).success, false, "OPERATOR cannot soft-delete reminder history");
  state.role = "OWNER";
  const ownerDeleted = await actions.softDeletePreventiveCareReminder({ success: false, message: "" }, form({ recordId: ownerReminder.id, expectedUpdatedAt: ownerReminder.updatedAt.toISOString(), deletionReason: "Duplicate schedule was created in error" }));
  assert.equal(ownerDeleted.success, true);
  assert.ok(ownerReminder.deletedAt instanceof Date);
  assert.equal(ownerReminder.deletedByUserId, userId);
  assert.ok(state.audits.some((audit: any) => audit.action === "PREVENTIVE_CARE_REMINDER_SOFT_DELETED" && audit.actorUserId === userId && audit.details.reason === "Duplicate schedule was created in error"));

  reset();
  const oneTime = await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ animalId, careType: "DEWORMING", description: "Deworm", initialDueDate: "2026-04-01" }));
  const old = state.reminders[0];
  const replacement = await actions.supersedePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: old.id, expectedUpdatedAt: old.updatedAt.toISOString(), replacementDueDate: "2026-04-15", reason: "New instruction" }));
  assert.equal(replacement.success, true);
  assert.equal(old.status, "SUPERSEDED");
  assert.equal(state.reminders.length, 2);
  assert.equal(state.reminders[1].supersedesReminderId, old.id);
  assert.ok(state.audits.some((audit: any) => audit.action === "PREVENTIVE_CARE_REMINDER_SUPERSEDED" && audit.details.replacementReminderId === state.reminders[1].id));
  assert.equal(oneTime.success, true);

  reset();
  state.role = "OWNER";
  state.careRecords.push({ id: careId, farmId, animalId, careType: "VACCINATION", productName: "Legacy vaccine", administeredAt: new Date("2025-01-01T08:00:00Z"), nextDueAt: new Date("2025-06-01T08:00:00Z"), deletedAt: null });
  const initialized = await actions.initializeReminderFromLegacyCare({ success: false, message: "" }, form({ sourceRecordId: careId, reason: "Reviewed previous care; still due" }));
  assert.equal(initialized.success, true);
  assert.equal(state.plans[0].sourcePreventiveCareRecordId, careId);
  assert.equal(state.reminders[0].dueDate.toISOString().slice(0, 10), "2025-06-01");
  const duplicateLegacy = await actions.initializeReminderFromLegacyCare({ success: false, message: "" }, form({ sourceRecordId: careId, reason: "Duplicate attempt" }));
  assert.equal(duplicateLegacy.success, false);
  state.role = "OPERATOR";
  assert.equal((await actions.initializeReminderFromLegacyCare({ success: false, message: "" }, form({ sourceRecordId: careId, reason: "Operator denied" }))).success, false, "legacy next-due initialization is OWNER-only");

  reset();
  const planResult = await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  const pending = state.reminders[0];
  state.failAudit = true;
  const auditFailure = await actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: pending.id, administeredAt: completedAt }));
  state.failAudit = false;
  assert.equal(auditFailure.success, false);
  assert.equal(state.reminders[0].status, "SCHEDULED", "audit failure rolls back the state transition");
  assert.equal(state.careRecords.length, 0, "audit failure rolls back actual care creation and recurrence creation");
  assert.equal(planResult.success, true);

  reset();
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form(planBase));
  const staleCompletion = state.reminders[0];
  const auditsBeforeCasConflict = state.audits.length;
  state.zeroReminderUpdate = true;
  const casConflict = await actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: staleCompletion.id, administeredAt: completedAt }));
  state.zeroReminderUpdate = false;
  assert.equal(casConflict.success, false, "a zero-row reminder compare-and-set returns a conflict");
  assert.equal(state.careRecords.length, 0, "a zero-row update rolls back the newly created care record");
  assert.equal(staleCompletion.status, "SCHEDULED", "a zero-row update does not mark the reminder completed");
  assert.equal(state.reminders.filter((row: any) => row.status === "SCHEDULED").length, 1, "a zero-row update rolls back recurrence creation");
  assert.equal(state.audits.length, auditsBeforeCasConflict, "a zero-row update rolls back every completion audit entry");

  reset();
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  const concurrentReminder = state.reminders[0];
  const concurrent = await Promise.all([
    actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: concurrentReminder.id, administeredAt: completedAt })),
    actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: concurrentReminder.id, administeredAt: completedAt })),
  ]);
  assert.equal(concurrent.filter((item: any) => item.success).length, 1, "only one concurrent completion wins");
  assert.equal(state.careRecords.length, 1);

  reset();
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  const rescheduleRaceReminder = state.reminders[0];
  const [raceComplete, raceReschedule] = await Promise.all([
    actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: rescheduleRaceReminder.id, administeredAt: completedAt })),
    actions.reschedulePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: rescheduleRaceReminder.id, expectedUpdatedAt: rescheduleRaceReminder.updatedAt.toISOString(), dueDate: "2026-03-20", reason: "Updated veterinary schedule" })),
  ]);
  assert.equal(raceComplete.success, true);
  assert.equal(raceReschedule.success, false, "rescheduling loses after completion wins the shared row lock");
  assert.equal(state.careRecords.length, 1);
  assert.equal(state.reminders.filter((row: any) => row.status === "SCHEDULED").length, 0, "one-time completion leaves no scheduled replacement");

  reset();
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  const cancelRaceReminder = state.reminders[0];
  const [raceCancel, raceCompletionAfterCancel] = await Promise.all([
    actions.cancelPreventiveCareReminder({ success: false, message: "" }, form({ reminderId: cancelRaceReminder.id, expectedUpdatedAt: cancelRaceReminder.updatedAt.toISOString(), reason: "No longer due" })),
    actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: cancelRaceReminder.id, administeredAt: completedAt })),
  ]);
  assert.equal(raceCancel.success, true);
  assert.equal(raceCompletionAfterCancel.success, false, "completion loses after cancellation wins the shared row lock");
  assert.equal(state.careRecords.length, 0, "a cancelled reminder cannot leave a care record after the race");
  assert.equal(cancelRaceReminder.status, "CANCELLED");

  reset();
  state.animalStatus = "SOLD";
  assert.equal((await actions.createPreventiveCarePlan({ success: false, message: "" }, form(planBase))).success, false, "inactive animals cannot receive plans");
  reset();
  assert.equal((await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, animalId: foreignAnimalId }))).success, false, "a foreign-farm animal cannot be used to create a reminder plan");
  assert.equal(state.plans.length, 0);
  state.animalStatus = "ACTIVE";
  await actions.createPreventiveCarePlan({ success: false, message: "" }, form({ ...planBase, recurrenceInterval: "", recurrenceUnit: "" }));
  state.animalStatus = "DECEASED";
  assert.equal((await actions.completePreventiveCareReminder({ success: false, message: "" }, form({ reminderId: state.reminders[0].id, administeredAt: completedAt }))).success, false, "inactive animals cannot complete reminders");
  reset();
  state.allowed = false;
  assert.equal((await actions.createPreventiveCarePlan({ success: false, message: "" }, form(planBase))).success, false, "anonymous/unauthorized direct action invocation is denied");
}
