"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { feedingEntrySchema } from "@/backend/feeding/validation";
import { toPrismaProductionDate } from "@/backend/milk/validation";

export type FeedingActionState = {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

const recordIdSchema = z.uuid();
const fieldValue = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

function parseEntry(formData: FormData) {
  return feedingEntrySchema.safeParse({
    animalId: fieldValue(formData, "animalId"),
    feedingDate: fieldValue(formData, "feedingDate"),
    feedingTime: fieldValue(formData, "feedingTime"),
    feedName: fieldValue(formData, "feedName"),
    quantity: fieldValue(formData, "quantity"),
    unit: fieldValue(formData, "unit"),
    notes: fieldValue(formData, "notes"),
  });
}

function failure(message: string, fieldErrors?: Record<string, string[]>): FeedingActionState {
  return { success: false, message, ...(fieldErrors ? { fieldErrors } : {}) };
}

function isKnownRequestError(error: unknown, code: string): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function auditSnapshot(record: {
  id: string;
  farmId: string;
  animalId: string;
  feedingDate: Date;
  feedingTime: string;
  feedName: string;
  quantity: Prisma.Decimal;
  unit: string;
  notes: string | null;
  recordedByUserId: string;
  createdAt: Date;
  deletedAt: Date | null;
  deletedByUserId: string | null;
}) {
  return {
    id: record.id,
    farmId: record.farmId,
    animalId: record.animalId,
    feedingDate: record.feedingDate.toISOString().slice(0, 10),
    feedingTime: record.feedingTime,
    feedName: record.feedName,
    quantity: record.quantity.toString(),
    unit: record.unit,
    notes: record.notes,
    recordedByUserId: record.recordedByUserId,
    createdAt: record.createdAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
    deletedByUserId: record.deletedByUserId,
  };
}

function feedingRecordSelect() {
  return {
    id: true,
    farmId: true,
    animalId: true,
    feedingDate: true,
    feedingTime: true,
    feedName: true,
    quantity: true,
    unit: true,
    notes: true,
    recordedByUserId: true,
    createdAt: true,
    deletedAt: true,
    deletedByUserId: true,
  };
}

async function findCorrectionAnimal(
  transaction: Prisma.TransactionClient,
  farmId: string,
  animalId: string,
  existingAnimalId: string,
) {
  return transaction.animal.findFirst({
    where: {
      id: animalId,
      farmId,
      ...(animalId === existingAnimalId ? {} : { status: "ACTIVE" }),
    },
    select: { id: true, animalCode: true },
  });
}

export async function createFeedingRecord(
  _previousState: FeedingActionState,
  formData: FormData,
): Promise<FeedingActionState> {
  const access = await authorizeFarmPermission("operational.records.create");
  if (!access.authorized) return failure("You are not authorized to record feeding activity.");

  const parsed = parseEntry(formData);
  if (!parsed.success) {
    return failure("Check the feeding record fields and try again.", parsed.error.flatten().fieldErrors);
  }

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const animal = await transaction.animal.findFirst({
        where: { id: parsed.data.animalId, farmId: farm.id, status: "ACTIVE" },
        select: { id: true, animalCode: true },
      });
      if (!animal) return { kind: "animal-unavailable" as const };

      const record = await transaction.feedingRecord.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          feedingDate: toPrismaProductionDate(parsed.data.feedingDate),
          feedingTime: parsed.data.feedingTime,
          feedName: parsed.data.feedName,
          quantity: new Prisma.Decimal(parsed.data.quantity),
          unit: parsed.data.unit,
          notes: parsed.data.notes,
          recordedByUserId: actor.id,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "FEEDING_RECORD_CREATED",
          entityType: "FeedingRecord",
          entityId: record.id,
          details: {
            feedingRecordId: record.id,
            animalId: animal.id,
            animalCode: animal.animalCode,
            feedingDate: parsed.data.feedingDate,
            feedingTime: parsed.data.feedingTime,
            feedName: parsed.data.feedName,
            quantity: parsed.data.quantity,
            unit: parsed.data.unit,
            notes: parsed.data.notes,
            recordedByUserId: actor.id,
          },
        },
      });
      return { kind: "created" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "animal-unavailable") {
      return failure("Select an active animal in this farm to record feeding.", {
        animalId: ["This animal is unavailable for feeding records."],
      });
    }

    revalidatePath("/feeding");
    return { success: true, message: "Feeding record saved successfully." };
  } catch (error) {
    if (isKnownRequestError(error, "P2034")) {
      return failure("The record changed while being saved. Refresh and try again.");
    }
    return failure("The feeding record could not be saved. Check the database connection and try again.");
  }
}

export async function correctFeedingRecord(
  _previousState: FeedingActionState,
  formData: FormData,
): Promise<FeedingActionState> {
  const access = await authorizeFarmPermission("operational.records.correct");
  if (!access.authorized) return failure("Only the farm OWNER can correct feeding records.");

  const recordId = recordIdSchema.safeParse(fieldValue(formData, "recordId"));
  const parsed = parseEntry(formData);
  if (!recordId.success || !parsed.success) {
    return failure("Check the feeding record and corrected values, then try again.", {
      ...(!recordId.success ? { recordId: ["Choose a valid feeding record."] } : {}),
      ...(parsed.success ? {} : parsed.error.flatten().fieldErrors),
    });
  }

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.feedingRecord.findFirst({
        where: { id: recordId.data, farmId: farm.id, deletedAt: null },
        select: feedingRecordSelect(),
      });
      if (!existing) return { kind: "not-found" as const };

      const animal = await findCorrectionAnimal(transaction, farm.id, parsed.data.animalId, existing.animalId);
      if (!animal) return { kind: "animal-unavailable" as const };

      const corrected = await transaction.feedingRecord.update({
        where: { id: existing.id, farmId: farm.id, deletedAt: null },
        data: {
          animalId: animal.id,
          feedingDate: toPrismaProductionDate(parsed.data.feedingDate),
          feedingTime: parsed.data.feedingTime,
          feedName: parsed.data.feedName,
          quantity: new Prisma.Decimal(parsed.data.quantity),
          unit: parsed.data.unit,
          notes: parsed.data.notes,
        },
        select: feedingRecordSelect(),
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "FEEDING_RECORD_CORRECTED",
          entityType: "FeedingRecord",
          entityId: existing.id,
          details: {
            feedingRecordId: existing.id,
            actorUserId: actor.id,
            previous: auditSnapshot(existing),
            corrected: auditSnapshot(corrected),
          },
        },
      });
      return { kind: "corrected" as const, previousAnimalId: existing.animalId, animalId: animal.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "not-found") return failure("That active feeding record could not be found in this farm.");
    if (outcome.kind === "animal-unavailable") {
      return failure("Select an active animal in this farm for the corrected record.", {
        animalId: ["This animal is unavailable for feeding records."],
      });
    }

    revalidatePath("/feeding");
    revalidatePath(`/animals/${outcome.previousAnimalId}`);
    if (outcome.animalId !== outcome.previousAnimalId) revalidatePath(`/animals/${outcome.animalId}`);
    return { success: true, message: "Feeding record corrected successfully." };
  } catch (error) {
    if (isKnownRequestError(error, "P2034")) return failure("This record changed while being corrected. Refresh and try again.");
    return failure("The feeding record could not be corrected. Check the database connection and try again.");
  }
}

export async function softDeleteFeedingRecord(
  _previousState: FeedingActionState,
  formData: FormData,
): Promise<FeedingActionState> {
  const access = await authorizeFarmPermission("operational.records.delete");
  if (!access.authorized) return failure("Only the farm OWNER can delete feeding records.");

  const parsedId = recordIdSchema.safeParse(fieldValue(formData, "recordId"));
  if (!parsedId.success) return failure("Choose a valid feeding record.", { recordId: ["Choose a valid feeding record."] });

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.feedingRecord.findFirst({
        where: { id: parsedId.data, farmId: farm.id, deletedAt: null },
        select: feedingRecordSelect(),
      });
      if (!existing) return { kind: "not-found" as const };

      const deleted = await transaction.feedingRecord.update({
        where: { id: existing.id, farmId: farm.id, deletedAt: null },
        data: { deletedAt: new Date(), deletedByUserId: actor.id },
        select: feedingRecordSelect(),
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "FEEDING_RECORD_SOFT_DELETED",
          entityType: "FeedingRecord",
          entityId: existing.id,
          details: {
            feedingRecordId: existing.id,
            actorUserId: actor.id,
            previous: auditSnapshot(existing),
            deleted: auditSnapshot(deleted),
          },
        },
      });
      return { kind: "deleted" as const, animalId: existing.animalId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "not-found") return failure("That active feeding record could not be found in this farm.");
    revalidatePath("/feeding");
    revalidatePath(`/animals/${outcome.animalId}`);
    return { success: true, message: "Feeding record deleted." };
  } catch (error) {
    if (isKnownRequestError(error, "P2034")) return failure("This record changed while being deleted. Refresh and try again.");
    return failure("The feeding record could not be deleted. Check the database connection and try again.");
  }
}
