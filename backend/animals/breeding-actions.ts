"use server";

import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  getNairobiCalendarDate,
  breedingServiceSchema,
  timestampIsNotFuture,
  heatRecordSchema,
  toBreedingDate,
} from "@/backend/animals/breeding-validation";

export type BreedingActionState = {
  success: boolean;
  message: string;
  recordId?: string;
  fieldErrors?: Record<string, string[]>;
};

const failure = (message: string, fieldErrors?: Record<string, string[]>): BreedingActionState => ({
  success: false,
  message,
  ...(fieldErrors ? { fieldErrors } : {}),
});

function formValues(formData: FormData) {
  return Object.fromEntries([...formData.entries()].filter(([key]) => !key.startsWith("$ACTION_")).map(([key, value]) => [
    key,
    typeof value === "string" && value.trim() === "" ? undefined : value,
  ]));
}

export async function createHeatRecord(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.records.create");
  if (!access.authorized) return failure("You are not authorized to create breeding records.");

  const parsed = heatRecordSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the heat observation fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  if (!timestampIsNotFuture(parsed.data.observedAt)) {
    return failure("Heat observations cannot be recorded for a future date and time.", { observedAt: ["Enter the current date and time or an earlier date and time."] });
  }

  const { farm, user } = access.context;
  const observedAt = new Date(parsed.data.observedAt);
  const observedDate = getNairobiCalendarDate(observedAt);

  try {
    const result = await prisma.$transaction(async (transaction) => {
      const lockedAnimals = await transaction.$queryRaw<Array<{ id: string; status: string; sex: string }>>`
        SELECT "id", "status", "sex" FROM "animals"
        WHERE "id" = ${parsed.data.animalId}::uuid AND "farmId" = ${farm.id}::uuid
        FOR UPDATE
      `;
      const animal = lockedAnimals[0];
      if (!animal) return { kind: "animal-unavailable" as const };
      if (animal.sex !== "FEMALE") return { kind: "not-female" as const };
      if (animal.status !== "ACTIVE") return { kind: "animal-inactive" as const };

      const currentCycle = await transaction.breedingCycle.findFirst({
        where: { farmId: farm.id, animalId: animal.id, deletedAt: null, status: { in: ["OPEN", "PREGNANT"] } },
        select: { id: true, startedOn: true, status: true },
      });
      if (currentCycle?.status === "PREGNANT") return { kind: "pregnant" as const };
      if (currentCycle && observedDate < currentCycle.startedOn.toISOString().slice(0, 10)) {
        return { kind: "before-cycle" as const };
      }

      const cycle = currentCycle ?? await transaction.breedingCycle.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          startedOn: toBreedingDate(observedDate),
          status: "OPEN",
          createdByUserId: user.id,
        },
        select: { id: true },
      });
      const record = await transaction.heatRecord.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          observedAt,
          observations: parsed.data.observations,
          notes: parsed.data.notes ?? null,
          recordedByUserId: user.id,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREEDING_HEAT_RECORD_CREATED",
          entityType: "HeatRecord",
          entityId: record.id,
          details: {
            animalId: animal.id,
            breedingCycleId: cycle.id,
            cycleOpened: !currentCycle,
            observedAt: observedAt.toISOString(),
          },
        },
      });
      return { kind: "created" as const, recordId: record.id, cycleOpened: !currentCycle };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "animal-unavailable") return failure("Choose an animal belonging to this farm.", { animalId: ["This animal is not available in the active farm."] });
    if (result.kind === "not-female") return failure("Heat observations can only be recorded for female animals.");
    if (result.kind === "animal-inactive") return failure("Breeding records can only be created for active animals.");
    if (result.kind === "pregnant") return failure("This animal already has a current pregnancy. Record the pregnancy outcome before adding a heat observation.");
    if (result.kind === "before-cycle") return failure("The heat observation cannot be earlier than the current breeding cycle start date.", { observedAt: ["Enter a time on or after the current cycle start date."] });

    revalidatePath(`/animals/${parsed.data.animalId}`);
    revalidatePath("/animals");
    return {
      success: true,
      message: result.cycleOpened
        ? "Heat observation recorded and a breeding cycle was opened."
        : "Heat observation recorded.",
      recordId: result.recordId,
    };
  } catch {
    return failure("The heat observation could not be saved. Check the database connection and try again.");
  }
}

export async function createBreedingService(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.records.create");
  if (!access.authorized) return failure("You are not authorized to create breeding records.");

  const parsed = breedingServiceSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the breeding service fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  if (!timestampIsNotFuture(parsed.data.serviceAt)) {
    return failure("Breeding service dates cannot be in the future.", { serviceAt: ["Enter the current date and time or an earlier date and time."] });
  }

  const { farm, user } = access.context;
  const serviceAt = new Date(parsed.data.serviceAt);
  const serviceDate = getNairobiCalendarDate(serviceAt);

  try {
    const result = await prisma.$transaction(async (transaction) => {
      const lockedAnimals = await transaction.$queryRaw<Array<{ id: string; status: string; sex: string }>>`
        SELECT "id", "status", "sex" FROM "animals"
        WHERE "id" = ${parsed.data.animalId}::uuid AND "farmId" = ${farm.id}::uuid
        FOR UPDATE
      `;
      const animal = lockedAnimals[0];
      if (!animal) return { kind: "animal-unavailable" as const };
      if (animal.sex !== "FEMALE") return { kind: "not-female" as const };
      if (animal.status !== "ACTIVE") return { kind: "animal-inactive" as const };

      const cycle = await transaction.breedingCycle.findFirst({
        where: { farmId: farm.id, animalId: animal.id, deletedAt: null, status: { in: ["OPEN", "PREGNANT"] } },
        select: { id: true, startedOn: true, status: true },
      });
      if (!cycle) return { kind: "cycle-unavailable" as const };
      if (cycle.status === "PREGNANT") return { kind: "pregnant" as const };
      if (serviceDate < cycle.startedOn.toISOString().slice(0, 10)) return { kind: "before-cycle" as const };

      if (parsed.data.sireIdentityState === "KNOWN" && parsed.data.farmBullAnimalId) {
        const farmBull = await transaction.animal.findFirst({
          where: { id: parsed.data.farmBullAnimalId, farmId: farm.id, status: "ACTIVE", sex: "MALE" },
          select: { id: true },
        });
        if (!farmBull) return { kind: "bull-unavailable" as const };
      }

      if (parsed.data.sireIdentityState === "KNOWN" && parsed.data.externalSireId) {
        const externalSire = await transaction.externalSire.findFirst({
          where: { id: parsed.data.externalSireId, farmId: farm.id, isActive: true },
          select: { id: true, sireType: true },
        });
        if (!externalSire) return { kind: "external-sire-unavailable" as const };
        const compatible = parsed.data.method === "AI"
          ? externalSire.sireType === "AI_SEMEN" || externalSire.sireType === "BOTH"
          : externalSire.sireType === "NATURAL_BULL" || externalSire.sireType === "BOTH";
        if (!compatible) return { kind: "sire-method-mismatch" as const };
      }

      const record = await transaction.breedingService.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          serviceAt,
          method: parsed.data.method,
          sireIdentityState: parsed.data.sireIdentityState,
          farmBullAnimalId: parsed.data.farmBullAnimalId ?? null,
          externalSireId: parsed.data.externalSireId ?? null,
          semenBatch: parsed.data.semenBatch ?? null,
          providerName: parsed.data.providerName ?? null,
          technicianName: parsed.data.technicianName ?? null,
          notes: parsed.data.notes ?? null,
          recordedByUserId: user.id,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREEDING_SERVICE_CREATED",
          entityType: "BreedingService",
          entityId: record.id,
          details: {
            animalId: animal.id,
            breedingCycleId: cycle.id,
            method: parsed.data.method,
            sireIdentityState: parsed.data.sireIdentityState,
            farmBullAnimalId: parsed.data.farmBullAnimalId ?? null,
            externalSireId: parsed.data.externalSireId ?? null,
            serviceAt: serviceAt.toISOString(),
          },
        },
      });
      return { kind: "created" as const, recordId: record.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "animal-unavailable") return failure("Choose an animal belonging to this farm.", { animalId: ["This animal is not available in the active farm."] });
    if (result.kind === "not-female") return failure("Breeding services can only be recorded for female animals.");
    if (result.kind === "animal-inactive") return failure("Breeding records can only be created for active animals.");
    if (result.kind === "cycle-unavailable") return failure("Record a heat observation to open a breeding cycle before adding a service.");
    if (result.kind === "pregnant") return failure("A service cannot be added to a cycle already marked pregnant.");
    if (result.kind === "before-cycle") return failure("The breeding service cannot be earlier than the current cycle start date.", { serviceAt: ["Enter a time on or after the current cycle start date."] });
    if (result.kind === "bull-unavailable") return failure("Choose an active male animal registered in this farm as the natural-mating bull.");
    if (result.kind === "external-sire-unavailable") return failure("Choose an active external sire registered in this farm.");
    if (result.kind === "sire-method-mismatch") return failure("The selected external sire is not configured for this service method.");

    revalidatePath(`/animals/${parsed.data.animalId}`);
    revalidatePath("/animals");
    return { success: true, message: "Breeding service recorded.", recordId: result.recordId };
  } catch {
    return failure("The breeding service could not be saved. Check the database connection and try again.");
  }
}
