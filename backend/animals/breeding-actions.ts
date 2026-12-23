"use server";

import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  getNairobiCalendarDate,
  estimateCalvingDateFromService,
  calvingRecordSchema,
  breedingServiceSchema,
  pregnancyCheckSchema,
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

const externalSireSchema = z.object({
  name: z.string().trim().min(1, "Enter the sire name.").max(200, "Use no more than 200 characters."),
  sireType: z.enum(["NATURAL_BULL", "AI_SEMEN", "BOTH"]),
  externalCode: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().max(100).optional()),
  breedName: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().max(100).optional()),
  notes: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().max(2000).optional()),
}).strict();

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

function refreshExternalSirePages() {
  revalidatePath("/breeding/sires");
  revalidatePath("/animals/[animalId]", "page");
}

function submittedString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function createExternalSire(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.externalSires.manage");
  if (!access.authorized) return failure("You are not authorized to manage external sires.");

  const parsed = externalSireSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the external sire fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

  const { farm, user } = access.context;
  try {
    const sire = await prisma.$transaction(async (transaction) => {
      const created = await transaction.externalSire.create({
        data: {
          farmId: farm.id,
          name: parsed.data.name,
          sireType: parsed.data.sireType,
          externalCode: parsed.data.externalCode ?? null,
          breedName: parsed.data.breedName ?? null,
          notes: parsed.data.notes ?? null,
          createdByUserId: user.id,
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "EXTERNAL_SIRE_CREATED",
          entityType: "ExternalSire",
          entityId: created.id,
          details: {
            name: parsed.data.name,
            sireType: parsed.data.sireType,
            externalCode: parsed.data.externalCode ?? null,
            breedName: parsed.data.breedName ?? null,
          },
        },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refreshExternalSirePages();
    return { success: true, message: `${parsed.data.name} was added to the external sire catalogue.`, recordId: sire.id };
  } catch {
    return failure("The external sire could not be saved. Check the database connection and try again.");
  }
}

async function setExternalSireActive(formData: FormData, active: boolean): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.externalSires.manage");
  if (!access.authorized) return failure("You are not authorized to manage external sires.");
  const parsedId = z.uuid().safeParse(submittedString(formData, "sireId"));
  if (!parsedId.success) return failure("The selected external sire is invalid.");

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const sire = await transaction.externalSire.findFirst({
        where: { id: parsedId.data, farmId: farm.id },
        select: { id: true, name: true, isActive: true, sireType: true },
      });
      if (!sire) return { kind: "not-found" as const };
      if (sire.isActive === active) return { kind: "unchanged" as const, name: sire.name };

      await transaction.externalSire.update({
        where: { id: sire.id, farmId: farm.id },
        data: {
          isActive: active,
          deactivatedAt: active ? null : new Date(),
          deactivatedByUserId: active ? null : user.id,
        },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: active ? "EXTERNAL_SIRE_REACTIVATED" : "EXTERNAL_SIRE_DEACTIVATED",
          entityType: "ExternalSire",
          entityId: sire.id,
          details: {
            name: sire.name,
            sireType: sire.sireType,
            previousIsActive: sire.isActive,
            isActive: active,
          },
        },
      });
      return { kind: "updated" as const, name: sire.name };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failure("That external sire could not be found in this farm.");
    refreshExternalSirePages();
    return { success: true, message: result.kind === "unchanged"
      ? `${result.name} is already ${active ? "active" : "inactive"}.`
      : `${result.name} was ${active ? "reactivated" : "deactivated"}.` };
  } catch {
    return failure(`The external sire could not be ${active ? "reactivated" : "deactivated"}. Check the database connection and try again.`);
  }
}

export async function deactivateExternalSire(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  return setExternalSireActive(formData, false);
}

export async function reactivateExternalSire(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  return setExternalSireActive(formData, true);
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

export async function createPregnancyCheck(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.records.create");
  if (!access.authorized) return failure("You are not authorized to create breeding records.");

  const parsed = pregnancyCheckSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the pregnancy check fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  if (!timestampIsNotFuture(parsed.data.checkedAt)) {
    return failure("Pregnancy checks cannot be recorded for a future date and time.", { checkedAt: ["Enter the current date and time or an earlier date and time."] });
  }

  const { farm, user } = access.context;
  const checkedAt = new Date(parsed.data.checkedAt);
  const checkedDate = getNairobiCalendarDate(checkedAt);
  const manualEstimate = parsed.data.estimatedCalvingDate ? toBreedingDate(parsed.data.estimatedCalvingDate) : null;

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
        where: {
          id: parsed.data.breedingCycleId,
          farmId: farm.id,
          animalId: animal.id,
          deletedAt: null,
          status: { in: ["OPEN", "PREGNANT"] },
        },
        select: { id: true, startedOn: true, status: true, calvingRecord: { select: { id: true } } },
      });
      if (!cycle) return { kind: "cycle-unavailable" as const };
      if (cycle.calvingRecord) return { kind: "already-calved" as const };
      if (checkedDate < getNairobiCalendarDate(cycle.startedOn)) return { kind: "before-cycle" as const };

      const service = await transaction.breedingService.findFirst({
        where: {
          ...(parsed.data.estimatedFromServiceId ? { id: parsed.data.estimatedFromServiceId } : {}),
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          deletedAt: null,
        },
        orderBy: { serviceAt: "asc" },
        select: { id: true, serviceAt: true },
      });
      if (!service) return { kind: "service-unavailable" as const };
      if (checkedDate < getNairobiCalendarDate(service.serviceAt)) return { kind: "before-service" as const };

      const estimatedCalvingDate = parsed.data.estimatedFromServiceId
        ? estimateCalvingDateFromService(service.serviceAt)
        : manualEstimate;
      const latestCheck = await transaction.pregnancyCheck.findFirst({
        where: { farmId: farm.id, animalId: animal.id, breedingCycleId: cycle.id, deletedAt: null },
        orderBy: [{ checkedAt: "desc" }, { id: "desc" }],
        select: { checkedAt: true },
      });
      const check = await transaction.pregnancyCheck.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          checkedAt,
          outcome: parsed.data.outcome,
          method: parsed.data.method ?? null,
          estimatedCalvingDate,
          estimatedFromServiceId: parsed.data.estimatedFromServiceId ?? null,
          examinerName: parsed.data.examinerName ?? null,
          notes: parsed.data.notes ?? null,
          recordedByUserId: user.id,
        },
        select: { id: true },
      });

      if ((!latestCheck || checkedAt >= latestCheck.checkedAt) && parsed.data.outcome !== "INCONCLUSIVE") {
        await transaction.breedingCycle.update({
          where: { id: cycle.id, farmId: farm.id, animalId: animal.id },
          data: {
            status: parsed.data.outcome === "PREGNANT" ? "PREGNANT" : "OPEN",
            closedAt: null,
            closureReason: null,
          },
        });
      }

      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREEDING_PREGNANCY_CHECK_CREATED",
          entityType: "PregnancyCheck",
          entityId: check.id,
          details: {
            animalId: animal.id,
            breedingCycleId: cycle.id,
            checkedAt: checkedAt.toISOString(),
            outcome: parsed.data.outcome,
            method: parsed.data.method ?? null,
            estimatedCalvingDate: estimatedCalvingDate?.toISOString().slice(0, 10) ?? null,
            estimatedFromServiceId: parsed.data.estimatedFromServiceId ?? null,
          },
        },
      });
      return { kind: "created" as const, recordId: check.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "animal-unavailable") return failure("Choose an animal belonging to this farm.", { animalId: ["This animal is not available in the active farm."] });
    if (result.kind === "not-female") return failure("Pregnancy checks can only be recorded for female animals.");
    if (result.kind === "animal-inactive") return failure("Breeding records can only be created for active animals.");
    if (result.kind === "cycle-unavailable") return failure("Choose an open or pregnant breeding cycle belonging to this animal.");
    if (result.kind === "already-calved") return failure("A pregnancy check cannot be added to a cycle that already has a calving record.");
    if (result.kind === "before-cycle") return failure("The pregnancy check cannot be earlier than the breeding cycle start date.", { checkedAt: ["Enter a time on or after the cycle start date."] });
    if (result.kind === "service-unavailable") return failure("A pregnancy check requires a recorded breeding service in this cycle.", { breedingCycleId: ["Record a breeding service before adding a pregnancy check."] });
    if (result.kind === "before-service") return failure("The pregnancy check cannot be earlier than the selected breeding service.", { checkedAt: ["Enter a time on or after the breeding service."] });

    revalidatePath(`/animals/${parsed.data.animalId}`);
    return { success: true, message: "Pregnancy check recorded.", recordId: result.recordId };
  } catch {
    return failure("The pregnancy check could not be saved. Check the database connection and try again.");
  }
}

export async function createCalvingRecord(_previous: BreedingActionState, formData: FormData): Promise<BreedingActionState> {
  const access = await authorizeFarmPermission("breeding.records.create");
  if (!access.authorized) return failure("You are not authorized to create breeding records.");

  const parsed = calvingRecordSchema.safeParse(formValues(formData));
  if (!parsed.success) return failure("Check the calving fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  if (!timestampIsNotFuture(parsed.data.calvedAt)) {
    return failure("Calving dates cannot be in the future.", { calvedAt: ["Enter the current date and time or an earlier date and time."] });
  }

  const { farm, user } = access.context;
  const calvedAt = new Date(parsed.data.calvedAt);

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
        where: {
          id: parsed.data.breedingCycleId,
          farmId: farm.id,
          animalId: animal.id,
          deletedAt: null,
          status: "PREGNANT",
        },
        select: { id: true, calvingRecord: { select: { id: true } } },
      });
      if (!cycle) return { kind: "cycle-unavailable" as const };
      if (cycle.calvingRecord) return { kind: "already-calved" as const };

      const pregnancyCheck = await transaction.pregnancyCheck.findFirst({
        where: {
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          deletedAt: null,
          outcome: { in: ["PREGNANT", "NOT_PREGNANT"] },
        },
        orderBy: [{ checkedAt: "desc" }, { id: "desc" }],
        select: { id: true, checkedAt: true, outcome: true },
      });
      if (!pregnancyCheck || pregnancyCheck.outcome !== "PREGNANT") return { kind: "pregnancy-check-unavailable" as const };
      if (calvedAt < pregnancyCheck.checkedAt) return { kind: "before-pregnancy-check" as const };

      const sireServiceIds = [...new Set(parsed.data.calves.flatMap((calf) => calf.sireServiceId ? [calf.sireServiceId] : []))];
      if (sireServiceIds.length) {
        const services = await transaction.breedingService.findMany({
          where: {
            id: { in: sireServiceIds },
            farmId: farm.id,
            animalId: animal.id,
            breedingCycleId: cycle.id,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (services.length !== sireServiceIds.length) return { kind: "sire-service-unavailable" as const };
      }

      const calving = await transaction.calvingRecord.create({
        data: {
          farmId: farm.id,
          animalId: animal.id,
          breedingCycleId: cycle.id,
          pregnancyCheckId: pregnancyCheck.id,
          calvedAt,
          outcome: parsed.data.outcome,
          notes: parsed.data.notes ?? null,
          recordedByUserId: user.id,
        },
        select: { id: true },
      });
      if (parsed.data.calves.length) {
        await transaction.calfBirth.createMany({
          data: parsed.data.calves.map((calf, index) => ({
            farmId: farm.id,
            animalId: animal.id,
            breedingCycleId: cycle.id,
            calvingRecordId: calving.id,
            sireServiceId: calf.sireServiceId ?? null,
            birthOrder: index + 1,
            sex: calf.sex ?? null,
            outcome: calf.outcome,
            notes: calf.notes ?? null,
            recordedByUserId: user.id,
          })),
        });
      }
      await transaction.breedingCycle.update({
        where: { id: cycle.id, farmId: farm.id, animalId: animal.id },
        data: { status: "CLOSED", closedAt: calvedAt, closureReason: "Calving recorded" },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "BREEDING_CALVING_RECORDED",
          entityType: "CalvingRecord",
          entityId: calving.id,
          details: {
            animalId: animal.id,
            breedingCycleId: cycle.id,
            pregnancyCheckId: pregnancyCheck.id,
            calvedAt: calvedAt.toISOString(),
            outcome: parsed.data.outcome,
            calfCount: parsed.data.calves.length,
          },
        },
      });
      return { kind: "created" as const, recordId: calving.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "animal-unavailable") return failure("Choose an animal belonging to this farm.", { animalId: ["This animal is not available in the active farm."] });
    if (result.kind === "not-female") return failure("Calving can only be recorded for female animals.");
    if (result.kind === "animal-inactive") return failure("Breeding records can only be created for active animals.");
    if (result.kind === "cycle-unavailable") return failure("Choose a current pregnant cycle belonging to this animal.");
    if (result.kind === "already-calved") return failure("A calving record already exists for this breeding cycle.");
    if (result.kind === "pregnancy-check-unavailable") return failure("A confirmed pregnancy check is required before recording calving.");
    if (result.kind === "before-pregnancy-check") return failure("The calving date cannot be earlier than the recorded pregnancy confirmation.", { calvedAt: ["Enter a time on or after the pregnancy check."] });
    if (result.kind === "sire-service-unavailable") return failure("Each calf's sire selection must be a service recorded in this breeding cycle.", { calves: ["Choose a service from this cycle or leave the sire unknown."] });

    revalidatePath(`/animals/${parsed.data.animalId}`);
    return { success: true, message: "Calving recorded and the breeding cycle closed.", recordId: result.recordId };
  } catch {
    return failure("The calving record could not be saved. Check the database connection and try again.");
  }
}
