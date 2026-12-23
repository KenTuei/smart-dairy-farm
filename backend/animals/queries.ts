import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { AnimalStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/backend/db/prisma";
import { animalFarmScope, authorizeFarmPermission, hasFarmPermission } from "@/backend/auth/authorization";

const ANIMAL_LIST_PAGE_SIZE = 25;
const animalStatuses = ["ACTIVE", "SOLD", "DECEASED", "TRANSFERRED", "MISSING", "CULLED"] as const satisfies readonly AnimalStatus[];
type AnimalListStatus = AnimalStatus | "ALL";
type AnimalListCursor = { id: string; animalCode: string; q: string; status: AnimalListStatus; farmId: string };
const CURSOR_VERSION = "v1";
const CURSOR_HMAC_CONTEXT = "smart-dairy-farm:animal-list-cursor:v1:";

function animalListCursorSecret() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) throw new Error("Animal list cursor signing is not configured with a sufficiently strong server secret.");
  return secret;
}

function encodeAnimalListCursor(animal: { id: string; animalCode: string }, q: string, status: AnimalListStatus, farmId: string, secret: string) {
  const payload = Buffer.from(JSON.stringify({ id: animal.id, animalCode: animal.animalCode, q, status, farmId })).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${CURSOR_HMAC_CONTEXT}${payload}`).digest("base64url");
  return `${CURSOR_VERSION}.${payload}.${signature}`;
}

function decodeAnimalListCursor(value: string, secret: string): AnimalListCursor | null {
  if (!value || value.length > 1024) return null;
  const parts = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (!parts) return null;
  try {
    const [, payload, suppliedSignature] = parts;
    const payloadBytes = Buffer.from(payload, "base64url");
    const suppliedSignatureBytes = Buffer.from(suppliedSignature, "base64url");
    if (payloadBytes.toString("base64url") !== payload || suppliedSignatureBytes.toString("base64url") !== suppliedSignature) return null;
    const expectedSignatureBytes = createHmac("sha256", secret).update(`${CURSOR_HMAC_CONTEXT}${payload}`).digest();
    if (suppliedSignatureBytes.length !== expectedSignatureBytes.length || !timingSafeEqual(suppliedSignatureBytes, expectedSignatureBytes)) return null;
    const parsed = JSON.parse(payloadBytes.toString("utf8")) as Partial<AnimalListCursor>;
    if (
      typeof parsed.id !== "string" || !z.uuid().safeParse(parsed.id).success ||
      typeof parsed.animalCode !== "string" || parsed.animalCode.length < 1 || parsed.animalCode.length > 50 ||
      typeof parsed.q !== "string" || parsed.q.length > 100 ||
      typeof parsed.status !== "string" || !(parsed.status === "ALL" || animalStatuses.includes(parsed.status as AnimalStatus)) ||
      typeof parsed.farmId !== "string" || !z.uuid().safeParse(parsed.farmId).success
    ) return null;
    return { id: parsed.id, animalCode: parsed.animalCode, q: parsed.q, status: parsed.status as AnimalListStatus, farmId: parsed.farmId };
  } catch {
    return null;
  }
}

export async function getAnimalsPageData(
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; after?: string | string[]; before?: string | string[] }>,
) {
  const access = await authorizeFarmPermission("animals.read");
  if (!access.authorized) {
    if (access.reason === "farm-missing") return { status: "missing" as const };
    if (access.reason === "farm-multiple") return { status: "multiple" as const };
    if (access.reason === "unavailable") return { status: "error" as const };
    return { status: "forbidden" as const };
  }
  try {
    const cursorSecret = animalListCursorSecret();
    const { q, status, after, before } = await searchParams;
    const { farm } = access.context;

    const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
    const statusFilter: AnimalListStatus | null = status === undefined
      ? "ALL"
      : typeof status === "string" && (status === "ALL" || animalStatuses.includes(status as AnimalStatus))
        ? status as AnimalListStatus
        : null;
    if (!statusFilter) return { status: "invalid-filter" as const };
    if ((after !== undefined && typeof after !== "string") || (before !== undefined && typeof before !== "string") || (after !== undefined && before !== undefined)) {
      return { status: "invalid-cursor" as const };
    }
    const direction = after !== undefined ? "after" as const : before !== undefined ? "before" as const : null;
    const cursor = direction ? decodeAnimalListCursor((direction === "after" ? after : before) as string, cursorSecret) : null;
    if (direction && (!cursor || cursor.q !== search || cursor.status !== statusFilter || cursor.farmId !== farm.id)) return { status: "invalid-cursor" as const };

    const filters: Prisma.AnimalWhereInput[] = [];
    if (statusFilter !== "ALL") filters.push({ status: statusFilter });
    if (search) filters.push({
      OR: [
        { animalCode: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
        { identifiers: { some: { farmId: farm.id, validTo: null, value: { contains: search, mode: "insensitive" } } } },
      ],
    });
    if (cursor && direction) {
      const comparison = direction === "after" ? "gt" : "lt";
      filters.push({ OR: [
        { animalCode: { [comparison]: cursor.animalCode } },
        { AND: [{ animalCode: cursor.animalCode }, { id: { [comparison]: cursor.id } }] },
      ] });
    }
    const where: Prisma.AnimalWhereInput = {
      ...animalFarmScope(access.context),
      ...(filters.length ? { AND: filters } : {}),
    };

    const [queriedAnimals, catalogue] = await Promise.all([prisma.animal.findMany({
      where,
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
      orderBy: direction === "before" ? [{ animalCode: "desc" }, { id: "desc" }] : [{ animalCode: "asc" }, { id: "asc" }],
      take: ANIMAL_LIST_PAGE_SIZE + 1,
    }), prisma.breed.findMany({
      where: { farmId: farm.id },
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    })]);
    const hasExtra = queriedAnimals.length > ANIMAL_LIST_PAGE_SIZE;
    let pageAnimals = queriedAnimals.slice(0, ANIMAL_LIST_PAGE_SIZE);
    if (direction === "before") pageAnimals = pageAnimals.reverse();
    const hasPreviousPage = pageAnimals.length > 0 && (direction === "before" ? hasExtra : direction === "after");
    const hasNextPage = pageAnimals.length > 0 && (direction === "before" ? true : hasExtra);
    const previousCursor = hasPreviousPage ? encodeAnimalListCursor(pageAnimals[0], search, statusFilter, farm.id, cursorSecret) : null;
    const nextCursor = hasNextPage ? encodeAnimalListCursor(pageAnimals.at(-1)!, search, statusFilter, farm.id, cursorSecret) : null;
    const breedById = new Map(catalogue.map((breed) => [breed.id, { name: breed.name }]));
    const breeds = catalogue.filter((breed) => breed.isActive);
    const animalsWithFarmBreeds = pageAnimals.map((animal) => {
      const { breedId, ...animalWithoutBreedId } = animal;
      return { ...animalWithoutBreedId, breed: breedId ? breedById.get(breedId) ?? null : null };
    });

    return {
      status: "ready" as const,
      farmName: farm.name,
      search,
      statusFilter,
      pageSize: ANIMAL_LIST_PAGE_SIZE,
      animals: animalsWithFarmBreeds,
      hasPreviousPage,
      hasNextPage,
      previousCursor,
      nextCursor,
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

export async function getExternalSireManagementData() {
  const access = await authorizeFarmPermission("breeding.externalSires.manage");
  if (!access.authorized) {
    if (access.reason === "anonymous") return { status: "anonymous" as const };
    if (access.reason === "farm-missing") return { status: "missing" as const };
    if (access.reason === "farm-multiple") return { status: "multiple" as const };
    if (access.reason === "unavailable") return { status: "error" as const };
    return { status: "forbidden" as const };
  }
  try {
    const externalSires = await prisma.externalSire.findMany({
      where: { farmId: access.context.farm.id },
      orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        sireType: true,
        externalCode: true,
        breedName: true,
        notes: true,
        isActive: true,
        deactivatedAt: true,
        createdAt: true,
      },
    });
    return { status: "ready" as const, farmName: access.context.farm.name, externalSires };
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
        select: {
          id: true, previousStatus: true, newStatus: true, reason: true, changedAt: true,
          actor: { select: { fullName: true } }, lifecycleEventId: true,
        },
      },
    },
  });

  if (!animal) return { status: "not-found" as const };

  const lifecycleRows = await prisma.animalLifecycleEvent.findMany({
    where: { farmId: farm.id, animalId: animal.id },
    orderBy: [{ eventDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, eventType: true, eventDate: true, salePrice: true, saleCurrency: true,
      buyerName: true, saleDestination: true, deathCause: true, transferDestination: true,
      receivingParty: true, reason: true, circumstances: true, notes: true,
      recordedByUserId: true, createdAt: true, supersedesEventId: true, correctionReason: true,
      recordedBy: { select: { fullName: true } },
    },
  });
  const [breedingCycles, farmBulls, externalSires] = animal.sex === "FEMALE" ? await Promise.all([
    prisma.breedingCycle.findMany({
    where: { farmId: farm.id, animalId: animal.id, deletedAt: null },
    orderBy: [{ startedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      startedOn: true,
      status: true,
      closedAt: true,
      closureReason: true,
      heatRecords: {
        where: { deletedAt: null },
        orderBy: [{ observedAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          observedAt: true,
          observations: true,
          notes: true,
          recordedBy: { select: { fullName: true } },
        },
      },
      services: {
        where: { deletedAt: null },
        orderBy: [{ serviceAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          serviceAt: true,
          method: true,
          sireIdentityState: true,
          semenBatch: true,
          providerName: true,
          technicianName: true,
          notes: true,
          farmBull: { select: { id: true, animalCode: true, name: true } },
          externalSire: { select: { id: true, name: true, externalCode: true, sireType: true } },
          recordedBy: { select: { fullName: true } },
        },
      },
      pregnancyChecks: {
        where: { deletedAt: null },
        orderBy: [{ checkedAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          checkedAt: true,
          outcome: true,
          method: true,
          estimatedCalvingDate: true,
          estimatedFromServiceId: true,
          examinerName: true,
          notes: true,
          recordedBy: { select: { fullName: true } },
        },
      },
      calvingRecord: {
        select: {
          id: true,
          pregnancyCheckId: true,
          calvedAt: true,
          outcome: true,
          notes: true,
          recordedBy: { select: { fullName: true } },
          calves: {
            where: { deletedAt: null },
            orderBy: { birthOrder: "asc" },
            select: {
              id: true,
              birthOrder: true,
              sex: true,
              outcome: true,
              notes: true,
              sireService: {
                select: {
                  id: true,
                  serviceAt: true,
                  method: true,
                  farmBull: { select: { animalCode: true, name: true } },
                  externalSire: { select: { name: true } },
                },
              },
              registeredAnimal: { select: { id: true, animalCode: true, name: true } },
            },
          },
        },
      },
    },
    }),
    prisma.animal.findMany({
      where: { farmId: farm.id, sex: "MALE", status: "ACTIVE" },
      orderBy: [{ animalCode: "asc" }, { id: "asc" }],
      select: { id: true, animalCode: true, name: true },
    }),
    prisma.externalSire.findMany({
      where: { farmId: farm.id, isActive: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, externalCode: true, sireType: true },
    }),
  ]) : [[], [], []];
  const lifecycleById = new Map(lifecycleRows.map((event) => [event.id, event]));
  const supersededIds = new Set(lifecycleRows.flatMap((event) => event.supersedesEventId ? [event.supersedesEventId] : []));
  const effectiveLifecycleEvents = lifecycleRows.filter((event) => !supersededIds.has(event.id)).map((event) => {
    const correctionHistory = [];
    let version: typeof event | undefined = event;
    const visited = new Set<string>();
    while (version && !visited.has(version.id)) {
      visited.add(version.id);
      correctionHistory.unshift({
        id: version.id,
        supersedesEventId: version.supersedesEventId,
        eventType: version.eventType,
        eventDate: version.eventDate,
        salePrice: version.salePrice?.toString() ?? null,
        saleCurrency: version.saleCurrency,
        buyerName: version.buyerName,
        saleDestination: version.saleDestination,
        deathCause: version.deathCause,
        transferDestination: version.transferDestination,
        receivingParty: version.receivingParty,
        reason: version.reason,
        circumstances: version.circumstances,
        notes: version.notes,
        recordedByUserId: version.recordedByUserId,
        recordedByName: version.recordedBy.fullName,
        createdAt: version.createdAt,
        correctionReason: version.correctionReason,
      });
      version = version.supersedesEventId ? lifecycleById.get(version.supersedesEventId) : undefined;
    }
    return {
      ...event,
      salePrice: event.salePrice?.toString() ?? null,
      recordedByName: event.recordedBy.fullName,
      corrected: correctionHistory.length > 1,
      correctionHistory,
    };
  });

  const relationships = await prisma.animalRelationship.findMany({
    where: {
      OR: [
        { offspringId: animal.id, offspring: { farmId: farm.id } },
        { parentId: animal.id, parent: { farmId: farm.id } },
      ],
    },
    select: {
      id: true,
      offspringId: true,
      parentId: true,
      externalSireId: true,
      relationshipType: true,
      externalSire: { select: { name: true, externalCode: true, breedName: true } },
    },
  });
  const relatedAnimalIds = [...new Set(relationships.flatMap((relationship) =>
    relationship.offspringId === animal.id
      ? relationship.parentId ? [relationship.parentId] : []
      : [relationship.offspringId],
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
      const parent = relationship.parentId ? relatedById.get(relationship.parentId) : undefined;
      const externalSire = relationship.parentId ? null : relationship.externalSire;
      if (!parent && !externalSire) return [];
      return [{ relationship, animal: parent ?? null, externalSire }];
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
    canManageLifecycle: hasFarmPermission(access.context.role, "animals.lifecycle.manage"),
    lifecycleEvents: effectiveLifecycleEvents,
    hasImportedLifecycleStatus: animal.status !== "ACTIVE" && effectiveLifecycleEvents.length === 0,
    breedingCycles,
    farmBulls,
    externalSires,
    canRecordHeat: animal.sex === "FEMALE" && animal.status === "ACTIVE"
      && !breedingCycles.some((cycle) => cycle.status === "PREGNANT")
      && hasFarmPermission(access.context.role, "breeding.records.create"),
    canRecordService: animal.sex === "FEMALE" && animal.status === "ACTIVE"
      && breedingCycles.some((cycle) => cycle.status === "OPEN")
      && hasFarmPermission(access.context.role, "breeding.records.create"),
    canRecordPregnancyCheck: animal.sex === "FEMALE" && animal.status === "ACTIVE"
      && breedingCycles.some((cycle) => ["OPEN", "PREGNANT"].includes(cycle.status)
        && cycle.services.length > 0 && !cycle.calvingRecord)
      && hasFarmPermission(access.context.role, "breeding.records.create"),
    canRecordCalving: animal.sex === "FEMALE" && animal.status === "ACTIVE"
      && breedingCycles.some((cycle) => cycle.status === "PREGNANT" && !cycle.calvingRecord
        && cycle.pregnancyChecks.filter((check) => check.outcome !== "INCONCLUSIVE").at(-1)?.outcome === "PREGNANT")
      && hasFarmPermission(access.context.role, "breeding.records.create"),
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
