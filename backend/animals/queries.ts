import "server-only";
import { z } from "zod";
import { getFarmContext } from "@/backend/farms/farm-context";
import { prisma } from "@/backend/db/prisma";

export async function getAnimalsPageData(
  searchParams: Promise<{ q?: string | string[] }>,
) {
  try {
    const [{ q }, farmContext] = await Promise.all([searchParams, getFarmContext()]);
    if (farmContext.status === "missing") return { status: "missing" as const };
    if (farmContext.status === "multiple") return { status: "multiple" as const };

    const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
    const animals = await prisma.animal.findMany({
      where: {
        farmId: farmContext.farm.id,
        ...(search
          ? {
              OR: [
                { animalCode: { contains: search, mode: "insensitive" as const } },
                { name: { contains: search, mode: "insensitive" as const } },
                {
                  identifiers: {
                    some: {
                      farmId: farmContext.farm.id,
                      validTo: null,
                      value: { contains: search, mode: "insensitive" as const },
                    },
                  },
                },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        animalCode: true,
        name: true,
        sex: true,
        dateOfBirth: true,
        status: true,
        breed: { select: { name: true } },
        identifiers: {
          where: { validTo: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { value: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const breeds = await prisma.breed.findMany({
      where: { farmId: farmContext.farm.id, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    return { status: "ready" as const, farmName: farmContext.farm.name, search, animals, breeds };
  } catch {
    return { status: "error" as const };
  }
}

export async function getAnimalProfileData(animalId: string) {
  if (!z.uuid().safeParse(animalId).success) return { status: "invalid-id" as const };

  let farmContext;
  try {
    farmContext = await getFarmContext();
  } catch {
    return { status: "error" as const };
  }

  if (farmContext.status === "missing") return { status: "missing" as const };
  if (farmContext.status === "multiple") return { status: "multiple" as const };

  const animal = await prisma.animal.findFirst({
    where: { id: animalId, farmId: farmContext.farm.id },
    select: {
      id: true,
      animalCode: true,
      name: true,
      sex: true,
      dateOfBirth: true,
      dateAcquired: true,
      source: true,
      status: true,
      color: true,
      notes: true,
      breedId: true,
      createdAt: true,
      updatedAt: true,
      identifiers: {
        orderBy: [{ isPrimary: "desc" }, { validFrom: "desc" }],
        select: {
          id: true,
          identifierType: true,
          value: true,
          isPrimary: true,
          validFrom: true,
          validTo: true,
        },
      },
      photos: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        select: { id: true, imageUrl: true, caption: true, isPrimary: true },
      },
      statusHistory: {
        orderBy: { changedAt: "desc" },
        select: { id: true, previousStatus: true, newStatus: true, reason: true, changedAt: true },
      },
    },
  });

  if (!animal) return { status: "not-found" as const };

  const relationships = await prisma.animalRelationship.findMany({
    where: { OR: [{ offspringId: animal.id }, { parentId: animal.id }] },
    select: { id: true, offspringId: true, parentId: true, relationshipType: true },
  });
  const relatedAnimalIds = [...new Set(relationships.map((relationship) =>
    relationship.offspringId === animal.id ? relationship.parentId : relationship.offspringId,
  ))];

  const [breed, relatedAnimals] = await Promise.all([
    animal.breedId
      ? prisma.breed.findFirst({
          where: { id: animal.breedId, farmId: farmContext.farm.id },
          select: { name: true, description: true },
        })
      : null,
    relatedAnimalIds.length
      ? prisma.animal.findMany({
          where: { id: { in: relatedAnimalIds }, farmId: farmContext.farm.id },
          select: { id: true, animalCode: true, name: true },
        })
      : [],
  ]);

  const relatedById = new Map(relatedAnimals.map((relatedAnimal) => [relatedAnimal.id, relatedAnimal]));
  const parents = relationships
    .filter((relationship) => relationship.offspringId === animal.id)
    .flatMap((relationship) => {
      const parent = relatedById.get(relationship.parentId);
      return parent ? [{ relationship, animal: parent }] : [];
    });
  const offspring = relationships
    .filter((relationship) => relationship.parentId === animal.id)
    .flatMap((relationship) => {
      const child = relatedById.get(relationship.offspringId);
      return child ? [{ relationship, animal: child }] : [];
    });

  return {
    status: "ready" as const,
    farmName: farmContext.farm.name,
    animal,
    breed,
    parents,
    offspring,
  };
}

export async function getAnimalEditData(animalId: string) {
  if (!z.uuid().safeParse(animalId).success) return { status: "invalid-id" as const };

  let farmContext;
  try {
    farmContext = await getFarmContext();
  } catch {
    return { status: "error" as const };
  }

  if (farmContext.status === "missing") return { status: "missing" as const };
  if (farmContext.status === "multiple") return { status: "multiple" as const };

  const animal = await prisma.animal.findFirst({
    where: { id: animalId, farmId: farmContext.farm.id },
    select: {
      id: true,
      animalCode: true,
      name: true,
      sex: true,
      breedId: true,
      dateOfBirth: true,
      dateAcquired: true,
      source: true,
      color: true,
      notes: true,
      identifiers: {
        where: { isPrimary: true, validTo: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { identifierType: true, value: true },
      },
    },
  });

  if (!animal) return { status: "not-found" as const };

  const breeds = await prisma.breed.findMany({
    where: {
      farmId: farmContext.farm.id,
      ...(animal.breedId
        ? { OR: [{ isActive: true }, { id: animal.breedId }] }
        : { isActive: true }),
    },
    select: { id: true, name: true, isActive: true },
    orderBy: { name: "asc" },
  });

  return { status: "ready" as const, farmName: farmContext.farm.name, animal, breeds };
}
