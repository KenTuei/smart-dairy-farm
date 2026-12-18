"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { animalRegistrationSchema } from "@/backend/animals/animal-registration-schema";
import type { AnimalFormState } from "@/backend/animals/animal-form-state";
import { getFarmContext } from "@/backend/farms/farm-context";
import { prisma } from "@/backend/db/prisma";
import { isActiveIdentifierUniqueViolation } from "@/backend/animals/identifier-constraint";

const textField = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" && value.trim() ? value : undefined;
};

export async function registerAnimal(
  previousState: AnimalFormState,
  formData: FormData,
): Promise<AnimalFormState> {
  const parsed = animalRegistrationSchema.safeParse({
    animalCode: textField(formData, "animalCode") ?? "",
    name: textField(formData, "name"),
    sex: textField(formData, "sex"),
    dateOfBirth: textField(formData, "dateOfBirth"),
    dateAcquired: textField(formData, "dateAcquired"),
    source: textField(formData, "source") ?? "OTHER",
    breedId: textField(formData, "breedId"),
    color: textField(formData, "color"),
    notes: textField(formData, "notes"),
    identifierType: textField(formData, "identifierType"),
    identifierValue: textField(formData, "identifierValue"),
  });

  if (!parsed.success) {
    return {
      success: false,
      message: "Check the highlighted fields and try again.",
      fieldErrors: parsed.error.flatten().fieldErrors,
      resetKey: previousState.resetKey,
    };
  }

  try {
    const farmContext = await getFarmContext();
    if (farmContext.status !== "ready") {
      return {
        success: false,
        message:
          farmContext.status === "missing"
            ? "Animal registration is unavailable because no active farm is configured."
            : "Animal registration is unavailable because more than one active farm is configured.",
        resetKey: previousState.resetKey,
      };
    }

    const input = parsed.data;
    if (input.breedId) {
      const breed = await prisma.breed.findFirst({
        where: { id: input.breedId, farmId: farmContext.farm.id, isActive: true },
        select: { id: true },
      });
      if (!breed) {
        return {
          success: false,
          message: "The selected breed is not available for this farm.",
          resetKey: previousState.resetKey,
        };
      }
    }

    if (input.identifierValue && input.identifierType) {
      const identifierExists = await prisma.animalIdentifier.findFirst({
        where: {
          farmId: farmContext.farm.id,
          identifierType: input.identifierType,
          value: { equals: input.identifierValue, mode: "insensitive" },
          validTo: null,
        },
        select: { id: true },
      });
      if (identifierExists) {
        return {
          success: false,
          message: "That identifier is already registered to an animal on this farm.",
          fieldErrors: { identifierValue: ["Use a unique identifier value."] },
          resetKey: previousState.resetKey,
        };
      }
    }

    await prisma.animal.create({
      data: {
        farmId: farmContext.farm.id,
        animalCode: input.animalCode,
        name: input.name || null,
        sex: input.sex,
        dateOfBirth: input.dateOfBirth ? new Date(`${input.dateOfBirth}T00:00:00.000Z`) : null,
        dateAcquired: input.dateAcquired
          ? new Date(`${input.dateAcquired}T00:00:00.000Z`)
          : null,
        source: input.source,
        breedId: input.breedId ?? null,
        color: input.color || null,
        notes: input.notes || null,
        identifiers:
          input.identifierValue && input.identifierType
            ? {
                create: {
                  farmId: farmContext.farm.id,
                  identifierType: input.identifierType,
                  value: input.identifierValue,
                  isPrimary: true,
                },
              }
            : undefined,
      },
    });

    revalidatePath("/animals");
    return {
      success: true,
      message: `${input.animalCode} was registered successfully.`,
      resetKey: previousState.resetKey + 1,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (isActiveIdentifierUniqueViolation(error)) {
        return {
          success: false,
          message: "That identifier was just registered to another animal on this farm. Use a different identifier.",
          fieldErrors: { identifierValue: ["Use a unique identifier value."] },
          resetKey: previousState.resetKey,
        };
      }
      return {
        success: false,
        message: "That animal code is already in use on this farm.",
        fieldErrors: { animalCode: ["Choose a different animal code."] },
        resetKey: previousState.resetKey,
      };
    }

    return {
      success: false,
      message: "The animal could not be saved. Check the database connection and try again.",
      resetKey: previousState.resetKey,
    };
  }
}

export async function updateAnimal(
  animalId: string,
  previousState: AnimalFormState,
  formData: FormData,
): Promise<AnimalFormState> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(animalId)) {
    return {
      success: false,
      message: "This animal could not be found in the active farm.",
      resetKey: previousState.resetKey,
    };
  }

  const parsed = animalRegistrationSchema.safeParse({
    animalCode: textField(formData, "animalCode") ?? "",
    name: textField(formData, "name"),
    sex: textField(formData, "sex"),
    dateOfBirth: textField(formData, "dateOfBirth"),
    dateAcquired: textField(formData, "dateAcquired"),
    source: textField(formData, "source") ?? "OTHER",
    breedId: textField(formData, "breedId"),
    color: textField(formData, "color"),
    notes: textField(formData, "notes"),
    identifierType: textField(formData, "identifierType"),
    identifierValue: textField(formData, "identifierValue"),
  });

  if (!parsed.success) {
    return {
      success: false,
      message: "Check the highlighted fields and try again.",
      fieldErrors: parsed.error.flatten().fieldErrors,
      resetKey: previousState.resetKey,
    };
  }

  try {
    const farmContext = await getFarmContext();
    if (farmContext.status !== "ready") {
      return {
        success: false,
        message:
          farmContext.status === "missing"
            ? "Animal editing is unavailable because no active farm is configured."
            : "Animal editing is unavailable because more than one active farm is configured.",
        resetKey: previousState.resetKey,
      };
    }

    const input = parsed.data;
    const outcome = await prisma.$transaction(async (transaction) => {
      const animal = await transaction.animal.findFirst({
        where: { id: animalId, farmId: farmContext.farm.id },
        select: { id: true, breedId: true },
      });
      if (!animal) return { kind: "not-found" as const };

      const duplicateCode = await transaction.animal.findFirst({
        where: {
          farmId: farmContext.farm.id,
          animalCode: input.animalCode,
          id: { not: animal.id },
        },
        select: { id: true },
      });
      if (duplicateCode) return { kind: "duplicate-code" as const };

      if (input.breedId) {
        const breed = await transaction.breed.findFirst({
          where: {
            id: input.breedId,
            farmId: farmContext.farm.id,
            ...(input.breedId === animal.breedId ? {} : { isActive: true }),
          },
          select: { id: true },
        });
        if (!breed) return { kind: "invalid-breed" as const };
      }

      const primaryIdentifiers = await transaction.animalIdentifier.findMany({
        where: { animalId: animal.id, farmId: farmContext.farm.id, isPrimary: true, validTo: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, identifierType: true, value: true },
      });
      const currentPrimary = primaryIdentifiers[0];
      const samePrimary = Boolean(
        currentPrimary &&
          input.identifierType &&
          input.identifierValue &&
          currentPrimary.identifierType === input.identifierType &&
          currentPrimary.value.toLocaleLowerCase() === input.identifierValue.toLocaleLowerCase(),
      );

      if (input.identifierType && input.identifierValue) {
        const duplicateIdentifier = await transaction.animalIdentifier.findFirst({
          where: {
            farmId: farmContext.farm.id,
            identifierType: input.identifierType,
            value: { equals: input.identifierValue, mode: "insensitive" },
            validTo: null,
            ...(samePrimary && currentPrimary ? { id: { not: currentPrimary.id } } : {}),
          },
          select: { id: true },
        });
        if (duplicateIdentifier) return { kind: "duplicate-identifier" as const };
      }

      await transaction.animal.update({
        where: { id: animal.id, farmId: farmContext.farm.id },
        data: {
          animalCode: input.animalCode,
          name: input.name || null,
          sex: input.sex,
          dateOfBirth: input.dateOfBirth ? new Date(`${input.dateOfBirth}T00:00:00.000Z`) : null,
          dateAcquired: input.dateAcquired ? new Date(`${input.dateAcquired}T00:00:00.000Z`) : null,
          source: input.source,
          breedId: input.breedId ?? null,
          color: input.color || null,
          notes: input.notes || null,
        },
      });

      if (!samePrimary) {
        if (primaryIdentifiers.length) {
          await transaction.animalIdentifier.updateMany({
            where: {
              id: { in: primaryIdentifiers.map((identifier) => identifier.id) },
              animalId: animal.id,
              farmId: farmContext.farm.id,
              validTo: null,
            },
            data: { validTo: new Date() },
          });
        }

        if (input.identifierType && input.identifierValue) {
          await transaction.animalIdentifier.create({
            data: {
              animalId: animal.id,
              farmId: farmContext.farm.id,
              identifierType: input.identifierType,
              value: input.identifierValue,
              isPrimary: true,
            },
          });
        }
      }

      return { kind: "updated" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (outcome.kind === "not-found") {
      return {
        success: false,
        message: "This animal could not be found in the active farm.",
        resetKey: previousState.resetKey,
      };
    }
    if (outcome.kind === "duplicate-code") {
      return {
        success: false,
        message: "That animal code is already in use on this farm.",
        fieldErrors: { animalCode: ["Choose a different animal code."] },
        resetKey: previousState.resetKey,
      };
    }
    if (outcome.kind === "invalid-breed") {
      return {
        success: false,
        message: "The selected breed is not available for this farm.",
        fieldErrors: { breedId: ["Choose an active breed for this farm."] },
        resetKey: previousState.resetKey,
      };
    }
    if (outcome.kind === "duplicate-identifier") {
      return {
        success: false,
        message: "That identifier is already registered to an animal on this farm.",
        fieldErrors: { identifierValue: ["Use a unique identifier value."] },
        resetKey: previousState.resetKey,
      };
    }

    revalidatePath("/animals");
    revalidatePath(`/animals/${animalId}`);
    revalidatePath(`/animals/${animalId}/edit`);
    return {
      success: true,
      message: "Animal record updated successfully.",
      resetKey: previousState.resetKey,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (isActiveIdentifierUniqueViolation(error)) {
        return {
          success: false,
          message: "That identifier was just registered to another animal on this farm.",
          fieldErrors: { identifierValue: ["Use a unique identifier value."] },
          resetKey: previousState.resetKey,
        };
      }
      return {
        success: false,
        message: "That animal code is already in use on this farm.",
        fieldErrors: { animalCode: ["Choose a different animal code."] },
        resetKey: previousState.resetKey,
      };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return {
        success: false,
        message: "This record changed during the update. Reload it and try again.",
        resetKey: previousState.resetKey,
      };
    }

    return {
      success: false,
      message: "The animal could not be updated. Check the database connection and try again.",
      resetKey: previousState.resetKey,
    };
  }
}
