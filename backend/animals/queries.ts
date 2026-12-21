import "server-only";
import { z } from "zod";
import { prisma } from "@/backend/db/prisma";
import { animalFarmScope, authorizeFarmPermission, hasFarmPermission } from "@/backend/auth/authorization";

export async function getAnimalsPageData(
  searchParams: Promise<{ q?: string | string[] }>,
) {
  const access = await authorizeFarmPermission("animals.read");
  if (!access.authorized) {
    if (access.reason === "farm-missing") return { status: "missing" as const };
    if (access.reason === "farm-multiple") return { status: "multiple" as const };
    if (access.reason === "unavailable") return { status: "error" as const };
    return { status: "forbidden" as const };
  }
  try {
    const { q } = await searchParams;
    const { farm } = access.context;

    const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
    const [animals, catalogue] = await Promise.all([prisma.animal.findMany({
      where: {
        ...animalFarmScope(access.context),
        ...(search
          ? {
              OR: [
                { animalCode: { contains: search, mode: "insensitive" as const } },
                { name: { contains: search, mode: "insensitive" as const } },
                {
                  identifiers: {
                    some: {
                      farmId: farm.id,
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
        breedId: true,
        identifiers: {
          where: { farmId: farm.id, validTo: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { value: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }), prisma.breed.findMany({
      where: { farmId: farm.id },
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    })]);
    const breedById = new Map(catalogue.map((breed) => [breed.id, { name: breed.name }]));
    const breeds = catalogue.filter((breed) => breed.isActive);
    const animalsWithFarmBreeds = animals.map(({ breedId, ...animal }) => ({ ...animal, breed: breedId ? breedById.get(breedId) ?? null : null }));

    return {
      status: "ready" as const,
      farmName: farm.name,
      search,
      animals: animalsWithFarmBreeds,
      breeds,
      canRegisterAnimals: hasFarmPermission(access.context.role, "animals.register"),
      canImportAnimals: hasFarmPermission(access.context.role, "animals.import"),
    };
  } catch {
    return { status: "error" as const };
  }
}

export async function getBreedManagementData() {
  const access = await authorizeFarmPermission("farm.breeds.manage");
  if (!access.authorized) {
    if (access.reason === "anonymous") return { status: "anonymous" as const };
    if (access.reason === "farm-missing") return { status: "missing" as const };
    if (access.reason === "farm-multiple") return { status: "multiple" as const };
    if (access.reason === "unavailable") return { status: "error" as const };
    return { status: "forbidden" as const };
  }
  try {
    const breeds = await prisma.breed.findMany({
      where: { farmId: access.context.farm.id },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, isActive: true, createdAt: true },
    });
    return { status: "ready" as const, farmName: access.context.farm.name, breeds };
  } catch {
    return { status: "error" as const };
  }
}

export async function getAnimalProfileData(animalId: string) {
  const access = await authorizeFarmPermission("animals.read");
  if (!access.authorized) {
    return access.reason === "farm-missing" ? { status: "missing" as const }
      : access.reason === "farm-multiple" ? { status: "multiple" as const }
        : access.reason === "unavailable" ? { status: "error" as const }
          : { status: "not-found" as const };
  }
  if (!z.uuid().safeParse(animalId).success) return { status: "invalid-id" as const };
  const { farm } = access.context;

  const animal = await prisma.animal.findFirst({
    where: animalFarmScope(access.context, animalId),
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
        where: { farmId: farm.id },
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
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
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
    where: {
      OR: [
        { offspringId: animal.id, offspring: { farmId: farm.id } },
        { parentId: animal.id, parent: { farmId: farm.id } },
      ],
    },
    select: { id: true, offspringId: true, parentId: true, relationshipType: true },
  });
  const relatedAnimalIds = [...new Set(relationships.map((relationship) =>
    relationship.offspringId === animal.id ? relationship.parentId : relationship.offspringId,
  ))];

  const [breed, relatedAnimals] = await Promise.all([
    animal.breedId
      ? prisma.breed.findFirst({
          where: { id: animal.breedId, farmId: farm.id },
          select: { name: true, description: true },
        })
      : null,
    relatedAnimalIds.length
      ? prisma.animal.findMany({
          where: { id: { in: relatedAnimalIds }, farmId: farm.id },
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
    farmName: farm.name,
    animal,
    breed,
    parents,
    offspring,
    canEdit: hasFarmPermission(access.context.role, "animals.edit"),
  };
}

export async function getAnimalEditData(animalId: string) {
  const access = await authorizeFarmPermission("animals.edit");
  if (!access.authorized) {
    return access.reason === "farm-missing" ? { status: "missing" as const }
      : access.reason === "farm-multiple" ? { status: "multiple" as const }
        : access.reason === "unavailable" ? { status: "error" as const }
          : { status: "not-found" as const };
  }
  if (!z.uuid().safeParse(animalId).success) return { status: "invalid-id" as const };
  const { farm } = access.context;

  const animal = await prisma.animal.findFirst({
    where: animalFarmScope(access.context, animalId),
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
        where: { farmId: farm.id, isPrimary: true, validTo: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { identifierType: true, value: true },
      },
    },
  });

  if (!animal) return { status: "not-found" as const };

  const breeds = await prisma.breed.findMany({
    where: {
      farmId: farm.id,
      ...(animal.breedId
        ? { OR: [{ isActive: true }, { id: animal.breedId }] }
        : { isActive: true }),
    },
    select: { id: true, name: true, isActive: true },
    orderBy: { name: "asc" },
  });

  return { status: "ready" as const, farmName: farm.name, animal, breeds };
}
