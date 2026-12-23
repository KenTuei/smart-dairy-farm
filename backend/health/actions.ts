"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import {
  animalHealthEpisodeSchema,
  animalHealthEpisodeCorrectionSchema,
  healthFollowUpSchema,
  healthFollowUpCorrectionSchema,
  healthRecordDeletionSchema,
  healthTreatmentSchema,
  healthTreatmentCorrectionSchema,
  preventiveCareRecordSchema,
  preventiveCareRecordCorrectionSchema,
  treatmentAdministrationSchema,
  treatmentAdministrationCorrectionSchema,
  veterinaryVisitSchema,
  veterinaryVisitCorrectionSchema,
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
      const animalId = (parsed.data as { animalId: string }).animalId;
      const lockedAnimals = await transaction.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status" FROM "animals"
        WHERE "id" = ${animalId}::uuid AND "farmId" = ${farm.id}::uuid
        FOR UPDATE
      `;
      const animal = lockedAnimals[0];
      if (!animal) return { kind: "animal-unavailable" as const };
      if (animal.status !== "ACTIVE") return { kind: "animal-inactive" as const };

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
    if (result.kind === "animal-inactive") return failure("New health records can only be created for active animals.", { animalId: ["This animal is no longer active."] });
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

type HealthCorrectionData = {
  correctionReason: string;
  expectedUpdatedAt: string;
  [key: string]: unknown;
};
type HealthCorrectionModel = "animalHealthEpisode" | "veterinaryVisit" | "healthTreatment" | "treatmentAdministration" | "preventiveCareRecord" | "healthFollowUp";
type HealthCorrectionSpec = {
  schema: z.ZodType;
  model: HealthCorrectionModel;
  entityType: string;
  fields: readonly string[];
  updateData: (data: HealthCorrectionData) => Record<string, unknown>;
};

const correctionSpecs = {
  AnimalHealthEpisode: {
    schema: animalHealthEpisodeCorrectionSchema,
    model: "animalHealthEpisode",
    entityType: "AnimalHealthEpisode",
    fields: ["observedAt", "severity", "symptoms", "observations", "status"],
    updateData: (data: HealthCorrectionData) => ({ observedAt: new Date(data.observedAt as string), severity: data.severity ?? null, symptoms: data.symptoms, observations: data.observations ?? null, status: data.status }),
  },
  VeterinaryVisit: {
    schema: veterinaryVisitCorrectionSchema,
    model: "veterinaryVisit",
    entityType: "VeterinaryVisit",
    fields: ["visitedAt", "providerName", "clinicName", "providerContact", "findings", "diagnosis", "recommendations"],
    updateData: (data: HealthCorrectionData) => ({ visitedAt: new Date(data.visitedAt as string), providerName: data.providerName ?? null, clinicName: data.clinicName ?? null, providerContact: data.providerContact ?? null, findings: data.findings, diagnosis: data.diagnosis ?? null, recommendations: data.recommendations ?? null }),
  },
  HealthTreatment: {
    schema: healthTreatmentCorrectionSchema,
    model: "healthTreatment",
    entityType: "HealthTreatment",
    fields: ["treatmentName", "medicationName", "dosage", "route", "frequency", "startDate", "endDate", "instructions"],
    updateData: (data: HealthCorrectionData) => ({ treatmentName: data.treatmentName, medicationName: data.medicationName ?? null, dosage: data.dosage ?? null, route: data.route ?? null, frequency: data.frequency ?? null, startDate: new Date(`${data.startDate as string}T00:00:00.000Z`), endDate: data.endDate ? new Date(`${data.endDate as string}T00:00:00.000Z`) : null, instructions: data.instructions ?? null }),
  },
  TreatmentAdministration: {
    schema: treatmentAdministrationCorrectionSchema,
    model: "treatmentAdministration",
    entityType: "TreatmentAdministration",
    fields: ["administeredAt", "dose", "notes"],
    updateData: (data: HealthCorrectionData) => ({ administeredAt: new Date(data.administeredAt as string), dose: data.dose ?? null, notes: data.notes ?? null }),
  },
  PreventiveCareRecord: {
    schema: preventiveCareRecordCorrectionSchema,
    model: "preventiveCareRecord",
    entityType: "PreventiveCareRecord",
    fields: ["careType", "productName", "productBatch", "administeredAt", "nextDueAt", "notes"],
    updateData: (data: HealthCorrectionData) => ({ careType: data.careType, productName: data.productName ?? null, productBatch: data.productBatch ?? null, administeredAt: new Date(data.administeredAt as string), nextDueAt: data.nextDueAt ? new Date(data.nextDueAt as string) : null, notes: data.notes ?? null }),
  },
  HealthFollowUp: {
    schema: healthFollowUpCorrectionSchema,
    model: "healthFollowUp",
    entityType: "HealthFollowUp",
    fields: ["scheduledAt", "completedAt", "observations", "outcome"],
    updateData: (data: HealthCorrectionData) => ({ scheduledAt: new Date(data.scheduledAt as string), completedAt: data.completedAt ? new Date(data.completedAt as string) : null, observations: data.observations ?? null, outcome: data.outcome ?? null }),
  },
} satisfies Record<string, HealthCorrectionSpec>;

function jsonSnapshot(record: Record<string, unknown>, fields: readonly string[]): Prisma.InputJsonObject {
  const values = Object.fromEntries(fields.map((field) => [field, record[field] ?? null]));
  return JSON.parse(JSON.stringify(values)) as Prisma.InputJsonObject;
}

async function lockHealthRecord(transaction: Prisma.TransactionClient, model: HealthCorrectionModel, recordId: string, farmId: string) {
  switch (model) {
    case "animalHealthEpisode": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "animal_health_episodes" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    case "veterinaryVisit": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "veterinary_visits" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    case "healthTreatment": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "health_treatments" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    case "treatmentAdministration": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "treatment_administrations" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    case "preventiveCareRecord": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "preventive_care_records" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
    case "healthFollowUp": return transaction.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "health_follow_ups" WHERE "id" = ${recordId}::uuid AND "farmId" = ${farmId}::uuid FOR UPDATE`;
  }
}

async function correctHealthRecord(
  recordType: keyof typeof correctionSpecs,
  _previous: HealthActionState,
  formData: FormData,
): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.records.correct");
  if (!access.authorized) return failure("Only an authorized farm owner can correct health records.");

  const values = Object.fromEntries(formData.entries());
  const recordId = values.recordId;
  if (typeof recordId !== "string" || !z.uuid().safeParse(recordId).success) return failure("The health record could not be found in this farm.");
  delete values.recordId;
  const spec = correctionSpecs[recordType];
  const parsed = spec.schema.safeParse(values);
  if (!parsed.success) return failure("Check the corrected fields and required reason, then try again.", parsed.error.flatten().fieldErrors as Record<string, string[]>);
  const data = parsed.data as HealthCorrectionData;

  const { farm, user } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const locked = await lockHealthRecord(transaction, spec.model, recordId, farm.id);
      if (!locked.length) return { kind: "not-found" as const };

      const delegate = transaction[spec.model] as unknown as {
        findFirst(args: { where: { id: string; farmId: string } }): Promise<Record<string, unknown> | null>;
        updateMany(args: { where: { id: string; farmId: string; updatedAt: Date }; data: Record<string, unknown> }): Promise<{ count: number }>;
      };
      const current = await delegate.findFirst({ where: { id: recordId, farmId: farm.id } });
      if (!current) return { kind: "not-found" as const };
      if (current.deletedAt) return { kind: "deleted" as const };
      const expectedUpdatedAt = new Date(data.expectedUpdatedAt);
      if (!(current.updatedAt instanceof Date) || current.updatedAt.getTime() !== expectedUpdatedAt.getTime()) return { kind: "conflict" as const };

      const before = jsonSnapshot(current, spec.fields);
      const update = await delegate.updateMany({
        where: { id: recordId, farmId: farm.id, updatedAt: current.updatedAt },
        data: spec.updateData(data),
      });
      if (update.count !== 1) return { kind: "conflict" as const };
      const corrected = await delegate.findFirst({ where: { id: recordId, farmId: farm.id } });
      if (!corrected) throw new Error("Corrected health record was not available inside its transaction.");

      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "HEALTH_RECORD_CORRECTED",
          entityType: spec.entityType,
          entityId: recordId,
          details: {
            correctionReason: data.correctionReason,
            before,
            after: jsonSnapshot(corrected, spec.fields),
          },
        },
      });
      return { kind: "corrected" as const, animalId: String(current.animalId), recordId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failure("The health record could not be found in this farm.");
    if (result.kind === "deleted") return failure("A soft-deleted health record cannot be corrected.");
    if (result.kind === "conflict") return failure("This health record changed while you were correcting it. Reload the record and try again.");
    revalidatePath("/health");
    revalidatePath(`/animals/${result.animalId}`);
    revalidatePath(`/animals/${result.animalId}/health`);
    revalidatePath(`/health/records/${recordType}/${result.recordId}`);
    if (recordType === "AnimalHealthEpisode") revalidatePath(`/health/episodes/${result.recordId}`);
    return { success: true, message: "Health record corrected. The previous and corrected values are retained in correction history.", recordId: result.recordId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return failure("This health record changed at the same time. Reload it and try again.");
    return failure("The correction could not be saved. No changes were applied; check the database connection and try again.");
  }
}

export async function correctAnimalHealthEpisode(previous: HealthActionState, formData: FormData) { return correctHealthRecord("AnimalHealthEpisode", previous, formData); }
export async function correctVeterinaryVisit(previous: HealthActionState, formData: FormData) { return correctHealthRecord("VeterinaryVisit", previous, formData); }
export async function correctHealthTreatment(previous: HealthActionState, formData: FormData) { return correctHealthRecord("HealthTreatment", previous, formData); }
export async function correctTreatmentAdministration(previous: HealthActionState, formData: FormData) { return correctHealthRecord("TreatmentAdministration", previous, formData); }
export async function correctPreventiveCareRecord(previous: HealthActionState, formData: FormData) { return correctHealthRecord("PreventiveCareRecord", previous, formData); }
export async function correctHealthFollowUp(previous: HealthActionState, formData: FormData) { return correctHealthRecord("HealthFollowUp", previous, formData); }

async function hasActiveHealthChildren(transaction: Prisma.TransactionClient, recordType: keyof typeof correctionSpecs, recordId: string, farmId: string, animalId: string): Promise<boolean> {
  if (recordType === "AnimalHealthEpisode") {
    const [visits, treatments, followUps] = await Promise.all([
      transaction.veterinaryVisit.count({ where: { farmId, animalId, healthEpisodeId: recordId, deletedAt: null } }),
      transaction.healthTreatment.count({ where: { farmId, animalId, healthEpisodeId: recordId, deletedAt: null } }),
      transaction.healthFollowUp.count({ where: { farmId, animalId, healthEpisodeId: recordId, deletedAt: null } }),
    ]);
    return visits + treatments + followUps > 0;
  }
  if (recordType === "HealthTreatment") {
    return (await transaction.treatmentAdministration.count({ where: { farmId, animalId, treatmentId: recordId, deletedAt: null } })) > 0;
  }
  return false;
}

async function softDeleteHealthRecord(recordType: keyof typeof correctionSpecs, _previous: HealthActionState, formData: FormData): Promise<HealthActionState> {
  const access = await authorizeFarmPermission("health.records.delete");
  if (!access.authorized) return failure("Only an authorized farm owner can delete health records.");
  const parsed = healthRecordDeletionSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return failure("Enter a valid health record ID and a non-empty deletion reason.", parsed.error.flatten().fieldErrors as Record<string, string[]>);

  const { farm, user } = access.context;
  const spec = correctionSpecs[recordType];
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const locked = await lockHealthRecord(transaction, spec.model, parsed.data.recordId, farm.id);
      if (!locked.length) return { kind: "not-found" as const };
      const delegate = transaction[spec.model] as unknown as {
        findFirst(args: { where: { id: string; farmId: string } }): Promise<(Record<string, unknown> & { animalId: string; updatedAt: Date; deletedAt: Date | null }) | null>;
        updateMany(args: { where: { id: string; farmId: string; updatedAt: Date; deletedAt: null }; data: Record<string, unknown> }): Promise<{ count: number }>;
      };
      const current = await delegate.findFirst({ where: { id: parsed.data.recordId, farmId: farm.id } });
      if (!current) return { kind: "not-found" as const };
      if (current.deletedAt) return { kind: "already-deleted" as const };
      if (current.updatedAt.getTime() !== new Date(parsed.data.expectedUpdatedAt).getTime()) return { kind: "conflict" as const };
      if (await hasActiveHealthChildren(transaction, recordType, parsed.data.recordId, farm.id, current.animalId)) return { kind: "has-active-children" as const };

      const changed = await delegate.updateMany({
        where: { id: parsed.data.recordId, farmId: farm.id, updatedAt: current.updatedAt, deletedAt: null },
        data: { deletedAt: new Date(), deletedByUserId: user.id },
      });
      if (changed.count !== 1) return { kind: "conflict" as const };
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: user.id,
          action: "HEALTH_RECORD_SOFT_DELETED",
          entityType: spec.entityType,
          entityId: parsed.data.recordId,
          details: {
            deletionReason: parsed.data.deletionReason,
            snapshot: jsonSnapshot(current, spec.fields),
          },
        },
      });
      return { kind: "deleted" as const, animalId: current.animalId, recordId: parsed.data.recordId };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failure("The health record could not be found in this farm.");
    if (result.kind === "already-deleted") return failure("This health record has already been deleted.");
    if (result.kind === "conflict") return failure("This health record changed while you were deleting it. Reload and try again.");
    if (result.kind === "has-active-children") return failure("This record has active linked health records. Delete or resolve those records first; no records were changed.");
    revalidatePath("/health");
    revalidatePath(`/animals/${result.animalId}`);
    revalidatePath(`/animals/${result.animalId}/health`);
    revalidatePath(`/health/records/${recordType}/${result.recordId}`);
    if (recordType === "AnimalHealthEpisode") revalidatePath(`/health/episodes/${result.recordId}`);
    return { success: true, message: "Health record soft-deleted. Its original values and deletion reason remain in the audit history.", recordId: result.recordId };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return failure("This health record changed at the same time. Reload it and try again.");
    return failure("The health record could not be deleted. No changes were applied; check the database connection and try again.");
  }
}

export async function softDeleteAnimalHealthEpisode(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("AnimalHealthEpisode", previous, formData); }
export async function softDeleteVeterinaryVisit(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("VeterinaryVisit", previous, formData); }
export async function softDeleteHealthTreatment(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("HealthTreatment", previous, formData); }
export async function softDeleteTreatmentAdministration(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("TreatmentAdministration", previous, formData); }
export async function softDeletePreventiveCareRecord(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("PreventiveCareRecord", previous, formData); }
export async function softDeleteHealthFollowUp(previous: HealthActionState, formData: FormData) { return softDeleteHealthRecord("HealthFollowUp", previous, formData); }
