"use server";

import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  healthRecordDeletionSchema,
  initializeLegacyPreventiveCareReminderSchema,
  preventiveCarePlanSchema,
  preventiveCarePlanStatusSchema,
  preventiveCareOccurrenceSchema,
  preventiveCareReminderCancelSchema,
  preventiveCareReminderCompletionSchema,
  preventiveCareReminderRescheduleSchema,
  preventiveCareReminderSupersedeSchema,
} from "@/backend/health/validation";
import { addPreventiveCareInterval, farmCalendarDate, type RecurrenceUnit } from "@/backend/health/reminder-date";
import type { HealthActionState } from "@/backend/health/actions";

type ReminderRow = Record<string, unknown> & {
  id: string; farmId: string; animalId: string; planId: string; dueDate: Date; status: string;
  updatedAt: Date; deletedAt: Date | null; preventiveCareRecordId: string | null;
};
type PlanRow = Record<string, unknown> & {
  id: string; farmId: string; animalId: string; careType: string; status: string;
  recurrenceInterval: number | null; recurrenceUnit: RecurrenceUnit | null;
};
type DynamicDelegate = {
  findFirst<T extends Record<string, unknown>>(args: object): Promise<T | null>;
  create<T extends Record<string, unknown>>(args: object): Promise<T>;
  updateMany(args: object): Promise<{ count: number }>;
};
type ReminderDb = {
  preventiveCarePlan: DynamicDelegate;
  preventiveCareReminder: DynamicDelegate;
  preventiveCareRecord: DynamicDelegate;
  animal: DynamicDelegate;
  farm: DynamicDelegate;
  auditLog: { create(args: object): Promise<unknown> };
  $queryRaw: typeof prisma.$queryRaw;
};

const failure = (message: string, fieldErrors?: Record<string, string[]>): HealthActionState => ({ success: false, message, ...(fieldErrors ? { fieldErrors } : {}) });
const db = (client: unknown) => client as ReminderDb;

function snapshot(row: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  return JSON.parse(JSON.stringify(Object.fromEntries(fields.map((field) => [field, row[field] ?? null])))) as Record<string, unknown>;
}

const planFields = ["careType", "description", "productName", "productReference", "status", "recurrenceInterval", "recurrenceUnit"] as const;
const reminderFields = ["planId", "dueDate", "status", "completedAt", "preventiveCareRecordId", "supersedesReminderId", "deletedAt", "deletedByUserId"] as const;

class ReminderCompletionConflict extends Error {}

async function lockAnimal(client: ReminderDb, farmId: string, animalId: string) {
  const rows = await client.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT "id", "status" FROM "animals" WHERE "id" = ${animalId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE
  `;
  return rows[0] ?? null;
}

async function lockReminder(client: ReminderDb, farmId: string, reminderId: string) {
  const rows = await client.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "preventive_care_reminders" WHERE "id" = ${reminderId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE
  `;
  return rows.length > 0;
}

async function lockPlan(client: ReminderDb, farmId: string, planId: string) {
  const rows = await client.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "preventive_care_plans" WHERE "id" = ${planId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE
  `;
  return rows.length > 0;
}

function revalidateHealth(animalId?: string, reminderId?: string) {
  revalidatePath("/health");
  if (animalId) revalidatePath(`/animals/${animalId}/health`);
  if (reminderId) revalidatePath(`/health/reminders/${reminderId}`);
}

function expectedVersionMatches(row: ReminderRow, expectedUpdatedAt: string) {
  return row.updatedAt.getTime() === new Date(expectedUpdatedAt).getTime();
}

export async function createPreventiveCarePlan(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.manage");
  if (!access.authorized) return failure("You are not authorized to manage preventive-care reminders.");
  const parsed = preventiveCarePlanSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Check the preventive-care plan fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const animal = await lockAnimal(tx, farm.id, parsed.data.animalId);
      if (!animal) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const plan = await tx.preventiveCarePlan.create<{ id: string; updatedAt: Date }>({ data: {
        farmId: farm.id, animalId: animal.id, careType: parsed.data.careType, description: parsed.data.description,
        productName: parsed.data.productName ?? null, productReference: parsed.data.productReference ?? null,
        recurrenceInterval: parsed.data.recurrenceInterval ?? null, recurrenceUnit: parsed.data.recurrenceUnit ?? null,
        createdByUserId: user.id,
      } });
      const reminder = await tx.preventiveCareReminder.create<{ id: string }>({ data: {
        farmId: farm.id, animalId: animal.id, planId: plan.id, dueDate: new Date(`${parsed.data.initialDueDate}T00:00:00.000Z`), createdByUserId: user.id,
      } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_PLAN_CREATED", entityType: "PreventiveCarePlan", entityId: plan.id, details: { after: { ...parsed.data, animalId: animal.id }, initialReminderId: reminder.id } } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_CREATED", entityType: "PreventiveCareReminder", entityId: reminder.id, details: { planId: plan.id, animalId: animal.id, dueDate: parsed.data.initialDueDate } } });
      return { kind: "created" as const, animalId: animal.id, reminderId: reminder.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("Choose an animal belonging to the active farm.");
    if (result.kind === "inactive") return failure("New preventive-care reminders can only be created for active animals.");
    revalidateHealth(result.animalId, result.reminderId);
    return { success: true, message: "Preventive-care plan and first reminder created.", recordId: result.reminderId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return failure("A reminder for this plan already exists or changed concurrently. Reload and try again.");
    return failure("The preventive-care plan could not be saved. Check the database connection and try again.");
  }
}

export async function initializeReminderFromLegacyCare(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.legacy.initialize");
  if (!access.authorized) return failure("Only an authorized farm owner can initialize a reminder from legacy care history.");
  const parsed = initializeLegacyPreventiveCareReminderSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("A valid care record and review reason are required.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const source = await tx.preventiveCareRecord.findFirst<Record<string, unknown> & { id: string; animalId: string; farmId: string; careType: string; productName: string | null; nextDueAt: Date | null; deletedAt: Date | null }>({ where: { id: parsed.data.sourceRecordId, farmId: farm.id, deletedAt: null } });
      if (!source || !source.nextDueAt) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, source.animalId);
      if (!animal) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const existing = await tx.preventiveCarePlan.findFirst<{ id: string }>({ where: { farmId: farm.id, animalId: animal.id, sourcePreventiveCareRecordId: source.id } });
      if (existing) return { kind: "exists" as const };
      const farmRow = await tx.farm.findFirst<{ timezone: string }>({ where: { id: farm.id }, select: { timezone: true } });
      const dueDate = farmCalendarDate(source.nextDueAt, farmRow?.timezone || "Africa/Nairobi");
      const plan = await tx.preventiveCarePlan.create<{ id: string }>({ data: {
        farmId: farm.id, animalId: animal.id, careType: source.careType,
        description: `Owner-reviewed reminder based on prior ${source.careType.replaceAll("_", " ").toLowerCase()} record`,
        productName: source.productName, sourcePreventiveCareRecordId: source.id, recurrenceInterval: null, recurrenceUnit: null, createdByUserId: user.id,
      } });
      const reminder = await tx.preventiveCareReminder.create<{ id: string }>({ data: { farmId: farm.id, animalId: animal.id, planId: plan.id, dueDate: new Date(`${dueDate}T00:00:00.000Z`), createdByUserId: user.id } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_INITIALIZED_FROM_LEGACY", entityType: "PreventiveCareReminder", entityId: reminder.id, details: { sourcePreventiveCareRecordId: source.id, planId: plan.id, dueDate, reason: parsed.data.reason } } });
      return { kind: "created" as const, animalId: animal.id, reminderId: reminder.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The care record with a next-due date could not be found in this farm.");
    if (result.kind === "inactive") return failure("A reminder cannot be initialized for an inactive animal.");
    if (result.kind === "exists") return failure("A reminder plan has already been initialized from this care record.");
    revalidateHealth(result.animalId, result.reminderId);
    return { success: true, message: "The historical due date was reviewed and initialized as a reminder.", recordId: result.reminderId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return failure("A reminder was initialized concurrently. Reload the care history.");
    return failure("The legacy reminder could not be initialized. No changes were applied.");
  }
}

export async function completePreventiveCareReminder(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.manage");
  if (!access.authorized) return failure("You are not authorized to complete preventive-care reminders.");
  const parsed = preventiveCareReminderCompletionSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter the actual date and valid care details.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const preflight = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: parsed.data.reminderId, farmId: farm.id }, select: { id: true, animalId: true } });
      if (!preflight) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, preflight.animalId);
      if (!animal || !(await lockReminder(tx, farm.id, preflight.id))) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const reminder = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: preflight.id, farmId: farm.id, deletedAt: null }, include: { plan: true } });
      if (!reminder) return { kind: "not-found" as const };
      if (reminder.status !== "SCHEDULED") return { kind: "not-scheduled" as const };
      const plan = reminder.plan as unknown as PlanRow;
      if (plan.status !== "ACTIVE") return { kind: "plan-inactive" as const };
      const farmRow = await tx.farm.findFirst<{ timezone: string }>({ where: { id: farm.id }, select: { timezone: true } });
      const timeZone = farmRow?.timezone || "Africa/Nairobi";
      const administeredAt = new Date(parsed.data.administeredAt);
      const nextDue = plan.status === "ACTIVE" && plan.recurrenceInterval && plan.recurrenceUnit
        ? addPreventiveCareInterval(administeredAt, plan.recurrenceInterval, plan.recurrenceUnit, timeZone)
        : null;
      const careRecord = await tx.preventiveCareRecord.create<{ id: string }>({ data: {
        farmId: farm.id, animalId: animal.id, submittedByUserId: user.id, careType: plan.careType,
        productName: parsed.data.productName ?? plan.productName ?? null, productBatch: parsed.data.productBatch ?? null,
        administeredAt, nextDueAt: nextDue ? new Date(`${nextDue}T00:00:00.000Z`) : null, notes: parsed.data.notes ?? null,
      } });
      const changed = await tx.preventiveCareReminder.updateMany({ where: { id: reminder.id, farmId: farm.id, status: "SCHEDULED", deletedAt: null, updatedAt: reminder.updatedAt }, data: { status: "COMPLETED", completedAt: administeredAt, preventiveCareRecordId: careRecord.id } });
      if (changed.count !== 1) throw new ReminderCompletionConflict();
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_COMPLETED", entityType: "PreventiveCareReminder", entityId: reminder.id, details: { before: snapshot(reminder, reminderFields), after: { status: "COMPLETED", completedAt: administeredAt.toISOString(), preventiveCareRecordId: careRecord.id }, careRecordId: careRecord.id } } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_CREATED_FROM_REMINDER", entityType: "PreventiveCareRecord", entityId: careRecord.id, details: { reminderId: reminder.id, animalId: animal.id, careType: plan.careType, administeredAt: administeredAt.toISOString() } } });
      let nextReminderId: string | undefined;
      if (nextDue) {
        const next = await tx.preventiveCareReminder.create<{ id: string }>({ data: { farmId: farm.id, animalId: animal.id, planId: plan.id, dueDate: new Date(`${nextDue}T00:00:00.000Z`), createdByUserId: user.id } });
        nextReminderId = next.id;
        await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_CREATED", entityType: "PreventiveCareReminder", entityId: next.id, details: { planId: plan.id, previousReminderId: reminder.id, dueDate: nextDue } } });
      }
      return { kind: "completed" as const, animalId: animal.id, reminderId: reminder.id, nextReminderId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The reminder could not be found in this farm.");
    if (result.kind === "inactive") return failure("Preventive care cannot be recorded for an inactive animal.");
    if (result.kind === "not-scheduled") return failure("Only a scheduled reminder can be completed.");
    if (result.kind === "plan-inactive") return failure("Review and activate the preventive-care plan before completing its reminder.");
    revalidateHealth(result.animalId, result.reminderId);
    if (result.nextReminderId) revalidateHealth(result.animalId, result.nextReminderId);
    return { success: true, message: result.nextReminderId ? "Care recorded and reminder completed. The next occurrence is scheduled." : "Care recorded and reminder completed.", recordId: result.reminderId };
  } catch (error) {
    if (error instanceof ReminderCompletionConflict) return failure("The reminder changed concurrently. Reload and try again.");
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return failure("The reminder changed concurrently or already has a scheduled occurrence. Reload and try again.");
    return failure("The reminder could not be completed. No changes were applied; check the database connection and try again.");
  }
}

async function mutateScheduledReminder(
  formData: FormData,
  schema: typeof preventiveCareReminderRescheduleSchema | typeof preventiveCareReminderCancelSchema | typeof preventiveCareReminderSupersedeSchema,
  operation: "reschedule" | "cancel" | "supersede",
): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.manage");
  if (!access.authorized) return failure("You are not authorized to manage preventive-care reminders.");
  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter a valid reminder, reason and date.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const data = parsed.data as { reminderId: string; expectedUpdatedAt: string; reason: string; dueDate?: string; replacementDueDate?: string };
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const preflight = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: data.reminderId, farmId: farm.id }, select: { id: true, animalId: true } });
      if (!preflight) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, preflight.animalId);
      if (!animal || !(await lockReminder(tx, farm.id, preflight.id))) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const current = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: preflight.id, farmId: farm.id, deletedAt: null }, include: { plan: true } });
      if (!current) return { kind: "not-found" as const };
      if (current.status !== "SCHEDULED") return { kind: "not-scheduled" as const };
      if ((current as unknown as { plan: PlanRow }).plan.status !== "ACTIVE") return { kind: "plan-inactive" as const };
      if (!expectedVersionMatches(current, data.expectedUpdatedAt)) return { kind: "conflict" as const };
      const before = snapshot(current, reminderFields);
      if (operation === "reschedule") {
        const changed = await tx.preventiveCareReminder.updateMany({ where: { id: current.id, farmId: farm.id, status: "SCHEDULED", deletedAt: null, updatedAt: current.updatedAt }, data: { dueDate: new Date(`${data.dueDate}T00:00:00.000Z`) } });
        if (changed.count !== 1) return { kind: "conflict" as const };
        await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_RESCHEDULED", entityType: "PreventiveCareReminder", entityId: current.id, details: { before, after: { ...before, dueDate: data.dueDate }, reason: data.reason } } });
        return { kind: "changed" as const, animalId: animal.id, reminderId: current.id };
      }
      if (operation === "cancel") {
        const changed = await tx.preventiveCareReminder.updateMany({ where: { id: current.id, farmId: farm.id, status: "SCHEDULED", deletedAt: null, updatedAt: current.updatedAt }, data: { status: "CANCELLED" } });
        if (changed.count !== 1) return { kind: "conflict" as const };
        await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_CANCELLED", entityType: "PreventiveCareReminder", entityId: current.id, details: { before, after: { ...before, status: "CANCELLED" }, reason: data.reason } } });
        return { kind: "changed" as const, animalId: animal.id, reminderId: current.id };
      }
      const changed = await tx.preventiveCareReminder.updateMany({ where: { id: current.id, farmId: farm.id, status: "SCHEDULED", deletedAt: null, updatedAt: current.updatedAt }, data: { status: "SUPERSEDED" } });
      if (changed.count !== 1) return { kind: "conflict" as const };
      const replacement = await tx.preventiveCareReminder.create<{ id: string }>({ data: { farmId: farm.id, animalId: animal.id, planId: current.planId, dueDate: new Date(`${data.replacementDueDate}T00:00:00.000Z`), supersedesReminderId: current.id, createdByUserId: user.id } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_SUPERSEDED", entityType: "PreventiveCareReminder", entityId: current.id, details: { before, after: { ...before, status: "SUPERSEDED" }, replacementReminderId: replacement.id, reason: data.reason } } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_CREATED", entityType: "PreventiveCareReminder", entityId: replacement.id, details: { supersedesReminderId: current.id, planId: current.planId, dueDate: data.replacementDueDate, reason: data.reason } } });
      return { kind: "changed" as const, animalId: animal.id, reminderId: current.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The reminder could not be found in this farm.");
    if (result.kind === "inactive") return failure("Reminders for inactive animals cannot be changed operationally.");
    if (result.kind === "not-scheduled") return failure("Only a scheduled reminder can be changed.");
    if (result.kind === "plan-inactive") return failure("Review and activate the preventive-care plan before changing its reminder.");
    if (result.kind === "conflict") return failure("This reminder changed concurrently. Reload and try again.");
    revalidateHealth(result.animalId, result.reminderId);
    return { success: true, message: operation === "reschedule" ? "Reminder rescheduled with its reason retained." : operation === "cancel" ? "Reminder cancelled with its reason retained." : "Reminder superseded; its replacement and prior history are retained.", recordId: result.reminderId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return failure("The reminder changed concurrently. Reload and try again.");
    return failure("The reminder could not be changed. No changes were applied; check the database connection and try again.");
  }
}

export async function reschedulePreventiveCareReminder(_previous: HealthActionState, formData: FormData) { return mutateScheduledReminder(formData, preventiveCareReminderRescheduleSchema, "reschedule"); }
export async function cancelPreventiveCareReminder(_previous: HealthActionState, formData: FormData) { return mutateScheduledReminder(formData, preventiveCareReminderCancelSchema, "cancel"); }
export async function supersedePreventiveCareReminder(_previous: HealthActionState, formData: FormData) { return mutateScheduledReminder(formData, preventiveCareReminderSupersedeSchema, "supersede"); }

export async function setPreventiveCarePlanStatus(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.manage");
  if (!access.authorized) return failure("You are not authorized to manage preventive-care plans.");
  const parsed = preventiveCarePlanStatusSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter a valid plan state and reason.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const plan = await tx.preventiveCarePlan.findFirst<PlanRow>({ where: { id: parsed.data.planId, farmId: farm.id } });
      if (!plan) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, plan.animalId);
      if (!animal) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const changed = await tx.preventiveCarePlan.updateMany({ where: { id: plan.id, farmId: farm.id, updatedAt: new Date(parsed.data.expectedUpdatedAt) }, data: {
        status: parsed.data.status,
        deactivatedAt: parsed.data.status === "DEACTIVATED" ? new Date() : null,
        deactivatedByUserId: parsed.data.status === "DEACTIVATED" ? user.id : null,
      } });
      if (changed.count !== 1) return { kind: "conflict" as const };
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_PLAN_STATUS_CHANGED", entityType: "PreventiveCarePlan", entityId: plan.id, details: { before: snapshot(plan, planFields), after: { ...snapshot(plan, planFields), status: parsed.data.status }, reason: parsed.data.reason } } });
      return { kind: "changed" as const, animalId: plan.animalId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The preventive-care plan could not be found in this farm.");
    if (result.kind === "inactive") return failure("Plans for inactive animals cannot be changed operationally.");
    if (result.kind === "conflict") return failure("The plan changed concurrently. Reload and try again.");
    revalidateHealth(result.animalId);
    return { success: true, message: "Preventive-care plan state updated with its reason retained." };
  } catch {
    return failure("The preventive-care plan could not be updated. No changes were applied.");
  }
}

export async function schedulePreventiveCareOccurrence(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.reminders.manage");
  if (!access.authorized) return failure("You are not authorized to manage preventive-care reminders.");
  const parsed = preventiveCareOccurrenceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter a due date and review reason.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const plan = await tx.preventiveCarePlan.findFirst<PlanRow>({ where: { id: parsed.data.planId, farmId: farm.id } });
      if (!plan) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, plan.animalId);
      if (!animal || !(await lockPlan(tx, farm.id, plan.id))) return { kind: "not-found" as const };
      if (animal.status !== "ACTIVE") return { kind: "inactive" as const };
      const currentPlan = await tx.preventiveCarePlan.findFirst<PlanRow>({ where: { id: plan.id, farmId: farm.id } });
      if (!currentPlan) return { kind: "not-found" as const };
      if (currentPlan.status !== "ACTIVE") return { kind: "plan-inactive" as const };
      const existing = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { planId: currentPlan.id, farmId: farm.id, status: "SCHEDULED", deletedAt: null } });
      if (existing) return { kind: "already-scheduled" as const };
      const reminder = await tx.preventiveCareReminder.create<{ id: string }>({ data: {
        farmId: farm.id, animalId: animal.id, planId: currentPlan.id,
        dueDate: new Date(`${parsed.data.dueDate}T00:00:00.000Z`), createdByUserId: user.id,
      } });
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_CREATED", entityType: "PreventiveCareReminder", entityId: reminder.id, details: { planId: currentPlan.id, animalId: animal.id, dueDate: parsed.data.dueDate, reason: parsed.data.reason, explicitAfterPlanReview: true } } });
      return { kind: "created" as const, animalId: animal.id, reminderId: reminder.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The preventive-care plan could not be found in this farm.");
    if (result.kind === "inactive") return failure("A reminder cannot be scheduled for an inactive animal.");
    if (result.kind === "plan-inactive") return failure("Review and activate the preventive-care plan before scheduling an occurrence.");
    if (result.kind === "already-scheduled") return failure("This plan already has a scheduled occurrence.");
    revalidateHealth(result.animalId, result.reminderId);
    return { success: true, message: "A new occurrence was scheduled after explicit plan review.", recordId: result.reminderId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return failure("A scheduled occurrence was created concurrently. Reload the plan.");
    return failure("The reminder could not be scheduled. No changes were applied; check the database connection and try again.");
  }
}

export async function softDeletePreventiveCareReminder(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.records.delete");
  if (!access.authorized) return failure("Only an authorized farm owner can remove reminders from active views.");
  const parsed = healthRecordDeletionSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter a valid reminder ID and a non-empty reason.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const tx = db(transaction);
      const reminder = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: parsed.data.recordId, farmId: farm.id } });
      if (!reminder) return { kind: "not-found" as const };
      const animal = await lockAnimal(tx, farm.id, reminder.animalId);
      if (!animal || !(await lockReminder(tx, farm.id, reminder.id))) return { kind: "not-found" as const };
      const current = await tx.preventiveCareReminder.findFirst<ReminderRow>({ where: { id: reminder.id, farmId: farm.id } });
      if (!current) return { kind: "not-found" as const };
      if (current.deletedAt) return { kind: "already-deleted" as const };
      if (!expectedVersionMatches(current, parsed.data.expectedUpdatedAt)) return { kind: "conflict" as const };
      const changed = await tx.preventiveCareReminder.updateMany({ where: { id: current.id, farmId: farm.id, updatedAt: current.updatedAt, deletedAt: null }, data: { deletedAt: new Date(), deletedByUserId: user.id } });
      if (changed.count !== 1) return { kind: "conflict" as const };
      await tx.auditLog.create({ data: { farmId: farm.id, actorUserId: user.id, action: "PREVENTIVE_CARE_REMINDER_SOFT_DELETED", entityType: "PreventiveCareReminder", entityId: current.id, details: { before: snapshot(current, reminderFields), reason: parsed.data.deletionReason } } });
      return { kind: "soft-deleted" as const, animalId: current.animalId, reminderId: current.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.kind === "not-found") return failure("The reminder could not be found in this farm.");
    if (result.kind === "already-deleted") return failure("This reminder has already been soft-deleted.");
    if (result.kind === "conflict") return failure("The reminder changed concurrently. Reload and try again.");
    revalidateHealth(result.animalId, result.reminderId);
    return { success: true, message: "Reminder soft-deleted with its original state retained in audit history.", recordId: result.reminderId };
  } catch {
    return failure("The reminder could not be soft-deleted. No changes were applied.");
  }
}
