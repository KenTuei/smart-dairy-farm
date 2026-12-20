"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { milkProductionEntrySchema, toPrismaProductionDate } from "@/backend/milk/validation";

export type MilkActionState = {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

const recordIdSchema = z.uuid();
const fieldValue = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

function failure(message: string, fieldErrors?: Record<string, string[]>): MilkActionState {
  return { success: false, message, ...(fieldErrors ? { fieldErrors } : {}) };
}

function parseEntry(formData: FormData) {
  return milkProductionEntrySchema.safeParse({
    animalId: fieldValue(formData, "animalId"),
    productionDate: fieldValue(formData, "productionDate"),
    session: fieldValue(formData, "session"),
    quantityLitres: fieldValue(formData, "quantityLitres"),
  });
}

function isKnownRequestError(error: unknown, code: string): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function isActiveEntryUniqueViolation(error: unknown): boolean {
  if (!isKnownRequestError(error, "P2002")) return false;
  const target = error.meta?.target;
  const indexName = "milk_productions_active_farm_animal_date_session_key";
  const expected = ["farmid", "animalid", "productiondate", "session"].sort();
  if (typeof target === "string" && target.trim().toLowerCase() === indexName) return true;
  const targetFields = typeof target === "string"
    ? target.split(",")
    : Array.isArray(target) ? target : null;
  if (!targetFields) return false;
  const normalized = targetFields.map((value) => String(value).replace(/[\s"'`]/g, "").toLowerCase()).sort();
  return normalized.length === expected.length && normalized.every((value, index) => value === expected[index]);
}

function prismaDateToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function auditSnapshot(record: {
  id: string;
  farmId: string;
  animalId: string;
  productionDate: Date;
  session: "MORNING" | "EVENING";
  quantityLitres: Prisma.Decimal;
  submittedByUserId: string;
  createdAt: Date;
  deletedAt: Date | null;
  deletedByUserId: string | null;
}) {
  return {
    id: record.id,
    farmId: record.farmId,
    animalId: record.animalId,
    productionDate: prismaDateToString(record.productionDate),
    session: record.session,
    quantityLitres: record.quantityLitres.toString(),
    submittedByUserId: record.submittedByUserId,
    createdAt: record.createdAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
    deletedByUserId: record.deletedByUserId,
  };
}

async function findEligibleAnimal(transaction: Prisma.TransactionClient, farmId: string, animalId: string) {
  return transaction.animal.findFirst({
    where: { id: animalId, farmId, sex: "FEMALE", status: "ACTIVE" },
    select: { id: true, animalCode: true },
  });
}

function duplicateEntryFailure(): MilkActionState {
  return failure("A milk entry already exists for this cow, date and session. Refresh the records and try again.", {
    session: ["This session has already been recorded for the selected cow and date."],
  });
}

export async function createMilkProduction(
  _previousState: MilkActionState,
  formData: FormData,
): Promise<MilkActionState> {
  const access = await authorizeFarmPermission("operational.records.create");
  if (!access.authorized) return failure("You are not authorized to record milk production.");

  const parsed = parseEntry(formData);
  if (!parsed.success) return failure("Check the milk entry fields and try again.", parsed.error.flatten().fieldErrors);

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const animal = await findEligibleAnimal(transaction, farm.id, parsed.data.animalId);
      if (!animal) return { kind: "animal-unavailable" as const };

      const entry = await transaction.milkProduction.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          productionDate: toPrismaProductionDate(parsed.data.productionDate),
          session: parsed.data.session,
          quantityLitres: new Prisma.Decimal(parsed.data.quantityLitres),
          submittedByUserId: actor.id,
        },
        select: {
          id: true,
          farmId: true,
          animalId: true,
          productionDate: true,
          session: true,
          quantityLitres: true,
          submittedByUserId: true,
          createdAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "MILK_PRODUCTION_CREATED",
          entityType: "MilkProduction",
          entityId: entry.id,
          details: {
            milkProductionId: entry.id,
            animalId: animal.id,
            animalCode: animal.animalCode,
            productionDate: parsed.data.productionDate,
            session: parsed.data.session,
            quantityLitres: parsed.data.quantityLitres,
            submittedByUserId: actor.id,
          },
        },
      });
      return { kind: "created" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "animal-unavailable") {
      return failure("Select an active female animal in this farm to record milk production.", { animalId: ["This animal is not eligible for milk recording."] });
    }

    revalidatePath("/milk");
    return { success: true, message: "Milk production entry recorded successfully." };
  } catch (error) {
    if (isActiveEntryUniqueViolation(error)) return duplicateEntryFailure();
    if (isKnownRequestError(error, "P2034")) return failure("This entry changed while being saved. Refresh and try again.");
    return failure("The milk entry could not be saved. Check the database connection and try again.");
  }
}

export async function correctMilkProduction(
  _previousState: MilkActionState,
  formData: FormData,
): Promise<MilkActionState> {
  const access = await authorizeFarmPermission("operational.records.correct");
  if (!access.authorized) return failure("Only the farm OWNER can correct submitted milk records.");

  const recordId = recordIdSchema.safeParse(fieldValue(formData, "recordId"));
  const parsed = parseEntry(formData);
  if (!recordId.success || !parsed.success) {
    return failure("Check the milk record and corrected values, then try again.", {
      ...(!recordId.success ? { recordId: ["Choose a valid milk record."] } : {}),
      ...(parsed.success ? {} : parsed.error.flatten().fieldErrors),
    });
  }

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.milkProduction.findFirst({
        where: { id: recordId.data, farmId: farm.id, deletedAt: null },
        select: {
          id: true,
          farmId: true,
          animalId: true,
          productionDate: true,
          session: true,
          quantityLitres: true,
          submittedByUserId: true,
          createdAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
      });
      if (!existing) return { kind: "not-found" as const };

      const animal = parsed.data.animalId === existing.animalId
        ? await transaction.animal.findFirst({
            where: { id: existing.animalId, farmId: farm.id },
            select: { id: true, animalCode: true },
          })
        : await findEligibleAnimal(transaction, farm.id, parsed.data.animalId);
      if (!animal) return { kind: "animal-unavailable" as const };

      const corrected = await transaction.milkProduction.update({
        where: { id: existing.id, farmId: farm.id, deletedAt: null },
        data: {
          animalId: animal.id,
          productionDate: toPrismaProductionDate(parsed.data.productionDate),
          session: parsed.data.session,
          quantityLitres: new Prisma.Decimal(parsed.data.quantityLitres),
        },
        select: {
          id: true,
          farmId: true,
          animalId: true,
          productionDate: true,
          session: true,
          quantityLitres: true,
          submittedByUserId: true,
          createdAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "MILK_PRODUCTION_CORRECTED",
          entityType: "MilkProduction",
          entityId: existing.id,
          details: {
            milkProductionId: existing.id,
            actorUserId: actor.id,
            previous: auditSnapshot(existing),
            corrected: auditSnapshot(corrected),
          },
        },
      });
      return { kind: "corrected" as const, previousAnimalId: existing.animalId, animalId: animal.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "not-found") return failure("That active milk record could not be found in this farm.");
    if (outcome.kind === "animal-unavailable") return failure("Select an active female animal in this farm to attach to the corrected record.", { animalId: ["This animal is not eligible for milk recording."] });
    revalidatePath("/milk");
    revalidatePath(`/animals/${outcome.previousAnimalId}`);
    if (outcome.animalId !== outcome.previousAnimalId) revalidatePath(`/animals/${outcome.animalId}`);
    return { success: true, message: "Milk production record corrected successfully." };
  } catch (error) {
    if (isActiveEntryUniqueViolation(error)) return duplicateEntryFailure();
    if (isKnownRequestError(error, "P2034")) return failure("This record changed while being corrected. Refresh and try again.");
    return failure("The milk record could not be corrected. Check the database connection and try again.");
  }
}

export async function softDeleteMilkProduction(
  _previousState: MilkActionState,
  formData: FormData,
): Promise<MilkActionState> {
  const access = await authorizeFarmPermission("operational.records.delete");
  if (!access.authorized) return failure("Only the farm OWNER can delete milk records.");

  const parsedId = recordIdSchema.safeParse(fieldValue(formData, "recordId"));
  if (!parsedId.success) return failure("Choose a valid milk record.", { recordId: ["Choose a valid milk record."] });

  const { farm, user: actor } = access.context;
  try {
    const outcome = await prisma.$transaction(async (transaction) => {
      const existing = await transaction.milkProduction.findFirst({
        where: { id: parsedId.data, farmId: farm.id, deletedAt: null },
        select: {
          id: true,
          farmId: true,
          animalId: true,
          productionDate: true,
          session: true,
          quantityLitres: true,
          submittedByUserId: true,
          createdAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
      });
      if (!existing) return { kind: "not-found" as const };

      const deletedAt = new Date();
      const deleted = await transaction.milkProduction.update({
        where: { id: existing.id, farmId: farm.id, deletedAt: null },
        data: { deletedAt, deletedByUserId: actor.id },
        select: {
          id: true,
          farmId: true,
          animalId: true,
          productionDate: true,
          session: true,
          quantityLitres: true,
          submittedByUserId: true,
          createdAt: true,
          deletedAt: true,
          deletedByUserId: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "MILK_PRODUCTION_SOFT_DELETED",
          entityType: "MilkProduction",
          entityId: existing.id,
          details: {
            milkProductionId: existing.id,
            actorUserId: actor.id,
            previous: auditSnapshot(existing),
            deleted: auditSnapshot(deleted),
          },
        },
      });
      return { kind: "deleted" as const, animalId: existing.animalId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "not-found") return failure("That active milk record could not be found in this farm.");
    revalidatePath("/milk");
    revalidatePath(`/animals/${outcome.animalId}`);
    return { success: true, message: "Milk production record deleted." };
  } catch (error) {
    if (isKnownRequestError(error, "P2034")) return failure("This record changed while being deleted. Refresh and try again.");
    return failure("The milk record could not be deleted. Check the database connection and try again.");
  }
}
