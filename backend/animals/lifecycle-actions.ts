"use server";

import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  animalLifecycleCorrectionSchema,
  animalLifecycleEventSchema,
  lifecycleEventDateIsNotFuture,
  toLifecycleDate,
  type AnimalLifecycleCorrectionInput,
  type AnimalLifecycleEventInput,
} from "@/backend/animals/lifecycle-validation";

export type LifecycleActionState = { success: boolean; message: string; eventId?: string; fieldErrors?: Record<string, string[]> };

type EventRecord = {
  id: string;
  eventType: AnimalLifecycleEventInput["eventType"];
  eventDate: Date;
  createdAt: Date;
  supersedesEventId: string | null;
};

type TransitionStatus = "ACTIVE" | "SOLD" | "DECEASED" | "TRANSFERRED" | "MISSING" | "CULLED";
type EventStatus = Exclude<TransitionStatus, "ACTIVE"> | "ACTIVE";

const failure = (message: string, fieldErrors?: Record<string, string[]>): LifecycleActionState => ({
  success: false,
  message,
  ...(fieldErrors ? { fieldErrors } : {}),
});

function formValues(formData: FormData) {
  return Object.fromEntries([...formData.entries()].map(([key, value]) => [
    key,
    typeof value === "string" && value.trim() === "" ? undefined : value,
  ]));
}

function statusAfter(current: TransitionStatus, eventType: AnimalLifecycleEventInput["eventType"]): EventStatus | null {
  if (current === "ACTIVE") {
    if (eventType === "SALE") return "SOLD";
    if (eventType === "DEATH") return "DECEASED";
    if (eventType === "TRANSFER_OUT") return "TRANSFERRED";
    if (eventType === "MISSING") return "MISSING";
    if (eventType === "CULLING") return "CULLED";
    return null;
  }
  if (current === "MISSING") {
    if (eventType === "MISSING_RECOVERY") return "ACTIVE";
    if (eventType === "DEATH") return "DECEASED";
    if (eventType === "CULLING") return "CULLED";
  }
  return null;
}

function eventDateString(event: EventRecord): string {
  return event.eventDate.toISOString().slice(0, 10);
}

function orderedEvents(events: EventRecord[]): EventRecord[] {
  return [...events].sort((left, right) => eventDateString(left).localeCompare(eventDateString(right)) ||
    left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id));
}

function effectiveEvents(events: EventRecord[]): EventRecord[] {
  const supersededIds = new Set(events.flatMap((event) => event.supersedesEventId ? [event.supersedesEventId] : []));
  return orderedEvents(events.filter((event) => !supersededIds.has(event.id)));
}

function optionalJsonString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function eventSnapshot(event: Record<string, unknown>): Prisma.InputJsonObject {
  return {
    id: String(event.id),
    farmId: optionalJsonString(event.farmId),
    animalId: optionalJsonString(event.animalId),
    recordedByUserId: optionalJsonString(event.recordedByUserId),
    createdAt: event.createdAt instanceof Date ? event.createdAt.toISOString() : optionalJsonString(event.createdAt),
    eventType: String(event.eventType),
    eventDate: event.eventDate instanceof Date ? event.eventDate.toISOString().slice(0, 10) : String(event.eventDate),
    salePrice: optionalJsonString(event.salePrice),
    saleCurrency: optionalJsonString(event.saleCurrency),
    buyerName: optionalJsonString(event.buyerName),
    saleDestination: optionalJsonString(event.saleDestination),
    deathCause: optionalJsonString(event.deathCause),
    transferDestination: optionalJsonString(event.transferDestination),
    receivingParty: optionalJsonString(event.receivingParty),
    reason: optionalJsonString(event.reason),
    circumstances: optionalJsonString(event.circumstances),
    notes: optionalJsonString(event.notes),
    supersedesEventId: optionalJsonString(event.supersedesEventId),
    correctionReason: optionalJsonString(event.correctionReason),
  };
}

function eventData(input: AnimalLifecycleEventInput | AnimalLifecycleCorrectionInput) {
  const common = {
    eventType: input.eventType,
    eventDate: toLifecycleDate(input.eventDate),
    salePrice: null as string | null,
    saleCurrency: null as string | null,
    buyerName: null as string | null,
    saleDestination: null as string | null,
    deathCause: null as string | null,
    transferDestination: null as string | null,
    receivingParty: null as string | null,
    reason: null as string | null,
    circumstances: null as string | null,
    notes: input.notes ?? null,
  };
  switch (input.eventType) {
    case "SALE": return {
      ...common,
      salePrice: input.salePrice ?? null,
      saleCurrency: input.saleCurrency,
      buyerName: input.buyerName ?? null,
      saleDestination: input.saleDestination ?? null,
    };
    case "DEATH": return { ...common, deathCause: input.deathCause ?? null };
    case "TRANSFER_OUT": return {
      ...common,
      transferDestination: input.transferDestination,
      receivingParty: input.receivingParty ?? null,
      reason: input.reason ?? null,
    };
    case "MISSING": return { ...common, circumstances: input.circumstances ?? null };
    case "CULLING": return { ...common, reason: input.reason };
    case "MISSING_RECOVERY": return { ...common, reason: input.reason };
  }
}

function isKnownError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

async function lockAnimal(transaction: Prisma.TransactionClient, farmId: string, animalId: string): Promise<boolean> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "animals"
    WHERE "id" = ${animalId}::uuid AND "farmId" = ${farmId}::uuid
    FOR UPDATE
  `;
  return rows.length > 0;
}

function invalidEventDate(input: { eventDate: string }): boolean {
  return !lifecycleEventDateIsNotFuture(input.eventDate);
}

function revalidateAnimal(animalId: string) {
  revalidatePath("/animals");
  revalidatePath(`/animals/${animalId}`);
  revalidatePath(`/animals/${animalId}/health`);
  revalidatePath("/health");
}

async function pausePreventiveCareOnInactiveTransition(
  transaction: Prisma.TransactionClient,
  farmId: string,
  animalId: string,
  actorUserId: string,
  lifecycleEventId: string,
  newStatus: string,
) {
  const reminders = await transaction.$queryRaw<Array<Record<string, unknown> & { id: string; planId: string; dueDate: Date; status: string }>>`
    SELECT "id", "planId", "dueDate", "status", "completedAt", "preventiveCareRecordId", "supersedesReminderId"
    FROM "preventive_care_reminders"
    WHERE "farmId" = ${farmId}::uuid AND "animalId" = ${animalId}::uuid
      AND "status" = 'SCHEDULED' AND "deletedAt" IS NULL
    FOR UPDATE
  `;
  for (const reminder of reminders) {
    await transaction.$executeRaw`
      UPDATE "preventive_care_reminders" SET "status" = 'CANCELLED', "updatedAt" = CURRENT_TIMESTAMP
      WHERE "farmId" = ${farmId}::uuid AND "animalId" = ${animalId}::uuid AND "id" = ${reminder.id}::uuid
        AND "status" = 'SCHEDULED' AND "deletedAt" IS NULL
    `;
    await transaction.auditLog.create({ data: {
      farmId, actorUserId, action: "PREVENTIVE_CARE_REMINDER_CANCELLED_BY_LIFECYCLE", entityType: "PreventiveCareReminder", entityId: reminder.id,
      details: { before: { planId: reminder.planId, dueDate: reminder.dueDate.toISOString().slice(0, 10), status: reminder.status }, after: { status: "CANCELLED" }, reason: `Animal lifecycle transition to ${newStatus}`, lifecycleEventId },
    } });
  }
  const plans = await transaction.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT "id", "status" FROM "preventive_care_plans"
    WHERE "farmId" = ${farmId}::uuid AND "animalId" = ${animalId}::uuid AND "status" = 'ACTIVE'
    FOR UPDATE
  `;
  for (const plan of plans) {
    await transaction.$executeRaw`
      UPDATE "preventive_care_plans" SET "status" = 'PAUSED', "updatedAt" = CURRENT_TIMESTAMP
      WHERE "farmId" = ${farmId}::uuid AND "animalId" = ${animalId}::uuid AND "id" = ${plan.id}::uuid AND "status" = 'ACTIVE'
    `;
    await transaction.auditLog.create({ data: {
      farmId, actorUserId, action: "PREVENTIVE_CARE_PLAN_PAUSED_BY_LIFECYCLE", entityType: "PreventiveCarePlan", entityId: plan.id,
      details: { before: { status: plan.status }, after: { status: "PAUSED" }, reason: `Animal lifecycle transition to ${newStatus}`, lifecycleEventId },
    } });
  }
}

export async function createAnimalLifecycleEvent(_previous: LifecycleActionState, formData: FormData): Promise<LifecycleActionState> {
  const access = await authorizeFarmPermission("animals.lifecycle.manage");
  if (!access.authorized) return failure("Only an authorized farm owner can manage animal lifecycle events.");

  const parsed = animalLifecycleEventSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the lifecycle event fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const input = parsed.data;
  if (invalidEventDate(input)) return failure("The event date cannot be in the future in the farm timezone.", { eventDate: ["Enter today or an earlier date."] });

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      if (!(await lockAnimal(transaction, farm.id, input.animalId))) return { kind: "not-found" as const };
      const animal = await transaction.animal.findFirst({
        where: { id: input.animalId, farmId: farm.id },
        select: { id: true, status: true },
      });
      if (!animal) return { kind: "not-found" as const };

      const events = await transaction.animalLifecycleEvent.findMany({
        where: { farmId: farm.id, animalId: animal.id },
        select: { id: true, eventType: true, eventDate: true, createdAt: true, supersedesEventId: true },
      });
      const latest = effectiveEvents(events as EventRecord[]).at(-1);
      if (latest && input.eventDate < eventDateString(latest)) return { kind: "out-of-order" as const };
      if (latest) {
        const latestStatusHistory = await transaction.animalStatusHistory.findFirst({
          where: { farmId: farm.id, animalId: animal.id, lifecycleEventId: latest.id },
          orderBy: { changedAt: "desc" },
          select: { newStatus: true },
        });
        if (!latestStatusHistory || latestStatusHistory.newStatus !== animal.status) return { kind: "inconsistent-history" as const };
      }
      const newStatus = statusAfter(animal.status as TransitionStatus, input.eventType);
      if (!newStatus) return { kind: "transition-denied" as const };

      const statusUpdate = await transaction.animal.updateMany({
        where: { id: animal.id, farmId: farm.id, status: animal.status },
        data: { status: newStatus },
      });
      if (statusUpdate.count !== 1) return { kind: "conflict" as const };
      const record = await transaction.animalLifecycleEvent.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          recordedByUserId: user.id,
          ...eventData(input),
        },
        select: { id: true, createdAt: true },
      });
      if (newStatus !== "ACTIVE") await pausePreventiveCareOnInactiveTransition(transaction, farm.id, animal.id, user.id, record.id, newStatus);
      await transaction.animalStatusHistory.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          actorUserId: user.id,
          lifecycleEventId: record.id,
          previousStatus: animal.status,
          newStatus,
          reason: input.eventType,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "ANIMAL_LIFECYCLE_EVENT_CREATED",
          entityType: "AnimalLifecycleEvent",
          entityId: record.id,
          details: {
            animalId: animal.id,
            previousStatus: animal.status,
            newStatus,
            event: eventSnapshot({ id: record.id, farmId: farm.id, animalId: animal.id, recordedByUserId: user.id, createdAt: record.createdAt, ...eventData(input) }),
          },
        },
      });
      return { kind: "created" as const, eventId: record.id, animalId: animal.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failure("This animal could not be found in the active farm.");
    if (result.kind === "out-of-order") return failure("The event date cannot be earlier than the latest lifecycle event.", { eventDate: ["Check the animal's lifecycle chronology."] });
    if (result.kind === "inconsistent-history") return failure("The animal status and lifecycle history do not agree. Review the record before adding another event.");
    if (result.kind === "transition-denied") return failure("This lifecycle transition is not allowed for the animal's current status.");
    if (result.kind === "conflict") return failure("The animal status changed during this operation. Reload and try again.");
    revalidateAnimal(result.animalId);
    return { success: true, message: "Lifecycle event recorded and animal status updated.", eventId: result.eventId };
  } catch (error) {
    if (isKnownError(error, "P2002") || isKnownError(error, "P2034")) return failure("The animal lifecycle changed at the same time. Reload and try again.");
    return failure("The lifecycle event could not be saved. No changes were applied; check the database connection and try again.");
  }
}

export async function correctAnimalLifecycleEvent(_previous: LifecycleActionState, formData: FormData): Promise<LifecycleActionState> {
  const access = await authorizeFarmPermission("animals.lifecycle.manage");
  if (!access.authorized) return failure("Only an authorized farm owner can manage animal lifecycle events.");

  const parsed = animalLifecycleCorrectionSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the correction fields and reason, then try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const input = parsed.data;
  if (invalidEventDate(input)) return failure("The event date cannot be in the future in the farm timezone.", { eventDate: ["Enter today or an earlier date."] });

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const target = await transaction.animalLifecycleEvent.findFirst({
        where: { id: input.eventId, farmId: farm.id },
        select: { id: true, animalId: true },
      });
      if (!target) return { kind: "not-found" as const };
      if (!(await lockAnimal(transaction, farm.id, target.animalId))) return { kind: "not-found" as const };
      const animal = await transaction.animal.findFirst({
        where: { id: target.animalId, farmId: farm.id },
        select: { id: true, status: true },
      });
      if (!animal) return { kind: "not-found" as const };

      const events = await transaction.animalLifecycleEvent.findMany({
        where: { farmId: farm.id, animalId: animal.id },
        select: {
          id: true, farmId: true, animalId: true, eventType: true, eventDate: true, createdAt: true,
          salePrice: true, saleCurrency: true, buyerName: true, saleDestination: true, deathCause: true,
          transferDestination: true, receivingParty: true, reason: true, circumstances: true, notes: true,
          supersedesEventId: true, correctionReason: true, recordedByUserId: true,
        },
      });
      const eventRows = events as Array<EventRecord & Record<string, unknown>>;
      const orderedLeaves = effectiveEvents(eventRows);
      const latest = orderedLeaves.at(-1);
      if (!latest || latest.id !== target.id) return { kind: "not-latest" as const };
      const byId = new Map(eventRows.map((event) => [event.id, event]));
      const chain = new Set<string>();
      let root = byId.get(target.id);
      while (root?.supersedesEventId) {
        if (chain.has(root.id)) return { kind: "invalid-chain" as const };
        chain.add(root.id);
        const parent = byId.get(root.supersedesEventId);
        if (!parent) return { kind: "invalid-chain" as const };
        root = parent;
      }
      if (!root || chain.has(root.id)) return { kind: "invalid-chain" as const };
      const rootStatusHistory = await transaction.animalStatusHistory.findFirst({
        where: { farmId: farm.id, animalId: animal.id, lifecycleEventId: root.id },
        orderBy: { changedAt: "asc" },
        select: { previousStatus: true },
      });
      const sourceStatus = rootStatusHistory?.previousStatus as TransitionStatus | null | undefined;
      if (!sourceStatus) return { kind: "inconsistent-history" as const };
      const currentEffectiveStatus = statusAfter(sourceStatus, latest.eventType);
      if (!currentEffectiveStatus || currentEffectiveStatus !== animal.status) return { kind: "inconsistent-history" as const };
      const newStatus = statusAfter(sourceStatus, input.eventType);
      if (!newStatus) return { kind: "transition-denied" as const };
      const latestOther = orderedLeaves.filter((event) => event.id !== latest.id).at(-1);
      if (latestOther && input.eventDate < eventDateString(latestOther)) return { kind: "out-of-order" as const };

      const statusUpdate = await transaction.animal.updateMany({
        where: { id: animal.id, farmId: farm.id, status: animal.status },
        data: { status: newStatus },
      });
      if (statusUpdate.count !== 1) return { kind: "conflict" as const };
      const record = await transaction.animalLifecycleEvent.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          recordedByUserId: user.id,
          supersedesEventId: target.id,
          correctionReason: input.correctionReason,
          ...eventData(input),
        },
        select: { id: true, createdAt: true },
      });
      if (newStatus !== "ACTIVE") await pausePreventiveCareOnInactiveTransition(transaction, farm.id, animal.id, user.id, record.id, newStatus);
      await transaction.animalStatusHistory.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          actorUserId: user.id,
          lifecycleEventId: record.id,
          previousStatus: animal.status,
          newStatus,
          reason: `Correction: ${input.correctionReason}`,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "ANIMAL_LIFECYCLE_EVENT_CORRECTED",
          entityType: "AnimalLifecycleEvent",
          entityId: record.id,
          details: {
            animalId: animal.id,
            originalEventId: target.id,
            supersedesEventId: target.id,
            correctionReason: input.correctionReason,
            previousStatus: animal.status,
            newStatus,
            previous: eventSnapshot(byId.get(target.id)! ),
            corrected: eventSnapshot({
              id: record.id, farmId: farm.id, animalId: animal.id, recordedByUserId: user.id, createdAt: record.createdAt,
              ...eventData(input), supersedesEventId: target.id, correctionReason: input.correctionReason,
            }),
          },
        },
      });
      return { kind: "corrected" as const, eventId: record.id, animalId: animal.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failure("The lifecycle event could not be found in the active farm.");
    if (result.kind === "not-latest") return failure("Only the latest effective lifecycle event can be corrected.");
    if (result.kind === "invalid-chain") return failure("The lifecycle correction history is inconsistent and cannot be changed safely.");
    if (result.kind === "inconsistent-history") return failure("The animal status and lifecycle history do not agree. Review the record before correcting it.");
    if (result.kind === "transition-denied") return failure("The corrected event would create an invalid lifecycle transition.");
    if (result.kind === "out-of-order") return failure("The corrected event date cannot move before a later lifecycle event.");
    if (result.kind === "conflict") return failure("The animal status changed during this operation. Reload and try again.");
    revalidateAnimal(result.animalId);
    return { success: true, message: "Lifecycle event correction recorded. The original event remains in history.", eventId: result.eventId };
  } catch (error) {
    if (isKnownError(error, "P2002") || isKnownError(error, "P2034")) return failure("This lifecycle event was corrected by another request. Reload and try again.");
    return failure("The lifecycle correction could not be saved. No changes were applied; check the database connection and try again.");
  }
}
