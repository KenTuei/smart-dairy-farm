"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  animalHealthEpisodeSchema,
  healthFollowUpSchema,
  healthTreatmentSchema,
  preventiveCareRecordSchema,
  treatmentAdministrationSchema,
  veterinaryVisitSchema,
} from "@/backend/health/validation";

export type HealthActionState = {
  success: boolean;
  message: string;
  recordId?: string;
  fieldErrors?: Record<string, string[]>;
};

const failure = (message: string, fieldErrors?: Record<string, string[]>): HealthActionState => ({
  success: false,
  message,
  ...(fieldErrors ? { fieldErrors } : {}),
});

const field = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

type CreationSpec<T> = {
  formData: FormData;
  schema: z.ZodType<T>;
  action: string;
  entityType: string;
  parentId?: (data: T) => string | undefined;
  parentModel?: "animalHealthEpisode" | "healthTreatment";
  create: (transaction: Prisma.TransactionClient, data: T, farmId: string, userId: string) => Promise<{ id: string }>;
  auditDetails: (recordId: string, data: T) => Record<string, string>;
};

async function createHealthRecord<T>(spec: CreationSpec<T>): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.records.create");
  if (!access.authorized) return failure("You are not authorized to create health records.");

  const parsed = spec.schema.safeParse(Object.fromEntries(spec.formData.entries()));
  if (!parsed.success) return failure("Check the health record fields and try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const animal = await transaction.animal.findFirst({
        where: { id: (parsed.data as { animalId: string }).animalId, farmId: farm.id },
        select: { id: true },
      });
      if (!animal) return { kind: "animal-unavailable" as const };

      const parentId = spec.parentId?.(parsed.data);
      if (parentId) {
        const where = { id: parentId, farmId: farm.id, animalId: animal.id, deletedAt: null };
        const parent = spec.parentModel === "animalHealthEpisode"
          ? await transaction.animalHealthEpisode.findFirst({ where, select: { id: true } })
          : await transaction.healthTreatment.findFirst({ where, select: { id: true } });
        if (!parent) return { kind: "parent-unavailable" as const };
      }

      const record = await spec.create(transaction, parsed.data, farm.id, user.id);
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: spec.action,
          entityType: spec.entityType,
          entityId: record.id,
          details: { recordId: record.id, ...spec.auditDetails(record.id, parsed.data) },
        },
      });
      return { kind: "created" as const, recordId: record.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "animal-unavailable") return failure("Choose an animal belonging to this farm.", { animalId: ["This animal is not available in the active farm."] });
    if (result.kind === "parent-unavailable") return failure("Choose an active parent record for this animal in this farm.");
    return { success: true, message: "Health record created successfully.", recordId: result.recordId };
  } catch {
    return failure("The health record could not be saved. Check the database connection and try again.");
  }
}

export async function createAnimalHealthEpisode(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: animalHealthEpisodeSchema,
    action: "HEALTH_EPISODE_CREATED",
    entityType: "AnimalHealthEpisode",
    create: (transaction, data, farmId, userId) => transaction.animalHealthEpisode.create({
      data: {
        farmId, animalId: data.animalId, reportedByUserId: userId,
        observedAt: new Date(data.observedAt), severity: data.severity, symptoms: data.symptoms,
        observations: data.observations, status: data.status,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId }),
  });
}

export async function createVeterinaryVisit(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: veterinaryVisitSchema,
    action: "VETERINARY_VISIT_CREATED",
    entityType: "VeterinaryVisit",
    parentId: (data) => data.healthEpisodeId,
    parentModel: "animalHealthEpisode",
    create: (transaction, data, farmId, userId) => transaction.veterinaryVisit.create({
      data: {
        farmId, animalId: data.animalId, healthEpisodeId: data.healthEpisodeId, submittedByUserId: userId,
        visitedAt: new Date(data.visitedAt), providerName: data.providerName, clinicName: data.clinicName,
        providerContact: data.providerContact, findings: data.findings, diagnosis: data.diagnosis,
        recommendations: data.recommendations,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId, ...(data.healthEpisodeId ? { healthEpisodeId: data.healthEpisodeId } : {}) }),
  });
}

export async function createHealthTreatment(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: healthTreatmentSchema,
    action: "HEALTH_TREATMENT_CREATED",
    entityType: "HealthTreatment",
    parentId: (data) => data.healthEpisodeId,
    parentModel: "animalHealthEpisode",
    create: (transaction, data, farmId, userId) => transaction.healthTreatment.create({
      data: {
        farmId, animalId: data.animalId, healthEpisodeId: data.healthEpisodeId, submittedByUserId: userId,
        treatmentName: data.treatmentName, medicationName: data.medicationName, dosage: data.dosage,
        route: data.route, frequency: data.frequency,
        startDate: new Date(`${data.startDate}T00:00:00.000Z`),
        endDate: data.endDate ? new Date(`${data.endDate}T00:00:00.000Z`) : undefined,
        instructions: data.instructions,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId, ...(data.healthEpisodeId ? { healthEpisodeId: data.healthEpisodeId } : {}) }),
  });
}

export async function createTreatmentAdministration(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: treatmentAdministrationSchema,
    action: "TREATMENT_ADMINISTRATION_CREATED",
    entityType: "TreatmentAdministration",
    parentId: (data) => data.treatmentId,
    parentModel: "healthTreatment",
    create: (transaction, data, farmId, userId) => transaction.treatmentAdministration.create({
      data: {
        farmId, animalId: data.animalId, treatmentId: data.treatmentId, administeredByUserId: userId,
        administeredAt: new Date(data.administeredAt), dose: data.dose, notes: data.notes,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId, treatmentId: data.treatmentId }),
  });
}

export async function createPreventiveCareRecord(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: preventiveCareRecordSchema,
    action: "PREVENTIVE_CARE_CREATED",
    entityType: "PreventiveCareRecord",
    create: (transaction, data, farmId, userId) => transaction.preventiveCareRecord.create({
      data: {
        farmId, animalId: data.animalId, submittedByUserId: userId, careType: data.careType,
        productName: data.productName, productBatch: data.productBatch, administeredAt: new Date(data.administeredAt),
        nextDueAt: data.nextDueAt ? new Date(data.nextDueAt) : undefined, notes: data.notes,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId }),
  });
}

export async function createHealthFollowUp(_previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  return createHealthRecord({
    formData,
    schema: healthFollowUpSchema,
    action: "HEALTH_FOLLOW_UP_CREATED",
    entityType: "HealthFollowUp",
    parentId: (data) => data.healthEpisodeId,
    parentModel: "animalHealthEpisode",
    create: (transaction, data, farmId, userId) => transaction.healthFollowUp.create({
      data: {
        farmId, animalId: data.animalId, healthEpisodeId: data.healthEpisodeId, submittedByUserId: userId,
        scheduledAt: new Date(data.scheduledAt), completedAt: data.completedAt ? new Date(data.completedAt) : undefined,
        observations: data.observations, outcome: data.outcome,
      },
      select: { id: true },
    }),
    auditDetails: (_recordId, data) => ({ animalId: data.animalId, healthEpisodeId: data.healthEpisodeId }),
  });
}
