"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { lockBreedCatalogue } from "@/backend/animals/breed-catalogue-lock";
import { breedNameSchema, standardDairyBreedNames } from "@/backend/animals/animal-registration-schema";

export type BreedActionState = { success: boolean; message: string; fieldErrors?: Record<string, string[]> };
const failed = (message: string, fieldErrors?: Record<string, string[]>): BreedActionState => ({ success: false, message, ...(fieldErrors ? { fieldErrors } : {}) });
const submitted = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};
function refreshBreedPages() {
  revalidatePath("/breeds");
  revalidatePath("/animals");
  revalidatePath("/animals/[animalId]/edit", "page");
}

export async function addBreed(_previous: BreedActionState, formData: FormData): Promise<BreedActionState> {
  const access = await authorizeFarmPermission("farm.breeds.manage");
  if (!access.authorized) return failed("You are not authorized to manage farm breeds.");
  const parsed = breedNameSchema.safeParse(submitted(formData, "name"));
  if (!parsed.success) return failed("Enter a valid breed name.", { name: parsed.error.issues.map((issue) => issue.message) });

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      await lockBreedCatalogue(transaction, farm.id);
      const existing = await transaction.breed.findFirst({
        where: { farmId: farm.id, name: { equals: parsed.data, mode: "insensitive" } },
        select: { id: true, isActive: true },
      });
      if (existing) return { kind: "exists" as const, active: existing.isActive };

      const breed = await transaction.breed.create({
        data: { farmId: farm.id, name: parsed.data },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREED_CREATED",
          entityType: "Breed",
          entityId: breed.id,
          details: { name: parsed.data },
        },
      });
      return { kind: "created" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "exists") return failed(result.active ? "That breed is already active on this farm." : "That breed already exists but is inactive. It was not duplicated.");
    refreshBreedPages();
    return { success: true, message: `${parsed.data} was added to the breed catalogue.` };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return failed("That breed already exists on this farm.");
    return failed("The breed could not be added. Check the database connection and try again.");
  }
}

export async function addStandardDairyBreeds(previous: BreedActionState, formData: FormData): Promise<BreedActionState> {
  void previous;
  void formData;
  const access = await authorizeFarmPermission("farm.breeds.manage");
  if (!access.authorized) return failed("You are not authorized to manage farm breeds.");

  const { farm, user } = access.context;
  try {
    const created = await prisma.$transaction(async (transaction) => {
      await lockBreedCatalogue(transaction, farm.id);
      const existing = await transaction.breed.findMany({
        where: { farmId: farm.id, name: { in: [...standardDairyBreedNames], mode: "insensitive" } },
        select: { name: true },
      });
      const existingNames = new Set(existing.map((breed) => breed.name.toLowerCase()));
      const missing = standardDairyBreedNames.filter((name) => !existingNames.has(name.toLowerCase()));
      for (const name of missing) {
        const breed = await transaction.breed.create({ data: { farmId: farm.id, name }, select: { id: true } });
        await transaction.auditLog.create({
          data: {
            farmId: farm.id,
            actorUserId: user.id,
            action: "BREED_CREATED",
            entityType: "Breed",
            entityId: breed.id,
            details: { name, source: "standard-dairy-catalogue" },
          },
        });
      }
      return missing.length;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (created) refreshBreedPages();
    return { success: true, message: created ? `Added ${created} missing standard breed${created === 1 ? "" : "s"}. Existing breeds, including inactive ones, were left unchanged.` : "All standard breeds already exist in the catalogue." };
  } catch {
    return failed("Standard breeds could not be added. Check the database connection and try again.");
  }
}

export async function deactivateBreed(_previous: BreedActionState, formData: FormData): Promise<BreedActionState> {
  const access = await authorizeFarmPermission("farm.breeds.manage");
  if (!access.authorized) return failed("You are not authorized to manage farm breeds.");
  const parsedId = z.uuid().safeParse(submitted(formData, "breedId"));
  if (!parsedId.success) return failed("The selected breed is invalid.");

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      await lockBreedCatalogue(transaction, farm.id);
      const breed = await transaction.breed.findFirst({ where: { id: parsedId.data, farmId: farm.id }, select: { id: true, name: true, isActive: true } });
      if (!breed) return { kind: "not-found" as const };
      if (!breed.isActive) return { kind: "unchanged" as const };

      await transaction.breed.update({ where: { id: breed.id, farmId: farm.id }, data: { isActive: false } });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREED_DEACTIVATED",
          entityType: "Breed",
          entityId: breed.id,
          details: { name: breed.name },
        },
      });
      return { kind: "deactivated" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failed("That breed could not be found in this farm.");
    if (result.kind === "unchanged") return { success: true, message: "That breed is already inactive." };
    refreshBreedPages();
    return { success: true, message: "Breed deactivated. Existing animal references were retained." };
  } catch {
    return failed("The breed could not be deactivated. Check the database connection and try again.");
  }
}

export async function reactivateBreed(_previous: BreedActionState, formData: FormData): Promise<BreedActionState> {
  const access = await authorizeFarmPermission("farm.breeds.manage");
  if (!access.authorized) return failed("You are not authorized to manage farm breeds.");
  const parsedId = z.uuid().safeParse(submitted(formData, "breedId"));
  if (!parsedId.success) return failed("The selected breed is invalid.");

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      await lockBreedCatalogue(transaction, farm.id);
      const breed = await transaction.breed.findFirst({ where: { id: parsedId.data, farmId: farm.id }, select: { id: true, name: true, isActive: true } });
      if (!breed) return { kind: "not-found" as const };
      if (breed.isActive) return { kind: "unchanged" as const };

      const activeDuplicate = await transaction.breed.findFirst({
        where: { farmId: farm.id, id: { not: breed.id }, isActive: true, name: { equals: breed.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (activeDuplicate) return { kind: "duplicate" as const };

      await transaction.breed.update({ where: { id: breed.id, farmId: farm.id }, data: { isActive: true } });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREED_REACTIVATED",
          entityType: "Breed",
          entityId: breed.id,
          details: { name: breed.name },
        },
      });
      return { kind: "reactivated" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failed("That breed could not be found in this farm.");
    if (result.kind === "duplicate") return failed("Another active breed has the same name. Resolve the duplicate before reactivating this breed.");
    if (result.kind === "unchanged") return { success: true, message: "That breed is already active." };
    refreshBreedPages();
    return { success: true, message: "Breed reactivated and available for new animal records." };
  } catch {
    return failed("The breed could not be reactivated. Check the database connection and try again.");
  }
}
