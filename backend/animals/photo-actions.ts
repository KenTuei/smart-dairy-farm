"use server";

import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { animalFarmScope, authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { AnimalPhotoStorageError, animalPhotoPublicIdBelongsTo, deleteAnimalPhotoAsset, uploadSanitizedAnimalPhoto } from "@/backend/animals/photo-storage";
import { AnimalPhotoValidationError, MAX_ANIMAL_PHOTO_BYTES, sanitizeAnimalPhoto } from "@/backend/animals/photo-validation";

export type AnimalPhotoActionState = {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

const failure = (message: string, fieldErrors?: Record<string, string[]>): AnimalPhotoActionState => ({
  success: false,
  message,
  ...(fieldErrors ? { fieldErrors } : {}),
});

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function lockAuthorizedAnimal(transaction: Prisma.TransactionClient, farmId: string, animalId: string) {
  const locked = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "animals"
    WHERE "id" = ${animalId}::uuid AND "farmId" = ${farmId}::uuid
    FOR UPDATE
  `;
  return locked.length > 0;
}

async function recordCleanupEvent(input: {
  farmId: string;
  actorUserId: string;
  animalId: string;
  publicId?: string;
  reason: string;
  action: "ANIMAL_PHOTO_CLEANUP_PENDING" | "ANIMAL_PHOTO_CLEANUP_SKIPPED";
}): Promise<boolean> {
  try {
    await prisma.auditLog.create({
      data: {
        farmId: input.farmId,
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: "AnimalPhotoAsset",
        entityId: input.animalId,
        details: {
          animalId: input.animalId,
          ...(input.publicId ? { publicId: input.publicId } : {}),
          cleanupStatus: input.action === "ANIMAL_PHOTO_CLEANUP_PENDING" ? "PENDING" : "SKIPPED",
          reason: input.reason,
        },
      },
    });
    return true;
  } catch {
    // A public ID is an opaque asset locator, not a credential or signed URL. It is logged only to support private manual recovery.
    console.error("Animal photo cleanup tracking could not be persisted.", {
      farmId: input.farmId,
      animalId: input.animalId,
      publicId: input.publicId,
      reason: input.reason,
      action: input.action,
    });
    return false;
  }
}

type CleanupSummary = { deleted: number; pendingRecorded: number; pendingUnrecorded: number; skippedRecorded: number; skippedUnrecorded: number };

async function cleanupAssets(input: {
  farmId: string;
  actorUserId: string;
  animalId: string;
  publicIds: string[];
  reason: string;
}): Promise<CleanupSummary> {
  const summary: CleanupSummary = { deleted: 0, pendingRecorded: 0, pendingUnrecorded: 0, skippedRecorded: 0, skippedUnrecorded: 0 };
  for (const publicId of input.publicIds) {
    if (!animalPhotoPublicIdBelongsTo(publicId, input.farmId, input.animalId)) {
      const recorded = await recordCleanupEvent({ ...input, publicId, reason: "OWNERSHIP_MISMATCH", action: "ANIMAL_PHOTO_CLEANUP_SKIPPED" });
      if (recorded) summary.skippedRecorded++; else summary.skippedUnrecorded++;
      continue;
    }

    let stillReferenced: { id: string } | null;
    try {
      // The schema has no unique constraint on publicId, so check the entire table by this opaque asset key.
      // Only existence is read; no other farm's photo data is returned or exposed.
      stillReferenced = await prisma.animalPhoto.findFirst({ where: { publicId }, select: { id: true } });
    } catch {
      const recorded = await recordCleanupEvent({ ...input, publicId, reason: "REFERENCE_CHECK_FAILED", action: "ANIMAL_PHOTO_CLEANUP_SKIPPED" });
      if (recorded) summary.skippedRecorded++; else summary.skippedUnrecorded++;
      continue;
    }
    if (stillReferenced) {
      const recorded = await recordCleanupEvent({ ...input, publicId, reason: "ASSET_STILL_REFERENCED", action: "ANIMAL_PHOTO_CLEANUP_SKIPPED" });
      if (recorded) summary.skippedRecorded++; else summary.skippedUnrecorded++;
      continue;
    }
    try {
      await deleteAnimalPhotoAsset(publicId, input.farmId, input.animalId);
      summary.deleted++;
    } catch {
      const recorded = await recordCleanupEvent({ ...input, publicId, reason: input.reason, action: "ANIMAL_PHOTO_CLEANUP_PENDING" });
      if (recorded) summary.pendingRecorded++; else summary.pendingUnrecorded++;
    }
  }
  return summary;
}

function cleanupMessage(summary: CleanupSummary, unidentifiedLegacyCount: number): string {
  const notices: string[] = [];
  if (unidentifiedLegacyCount) notices.push(`${unidentifiedLegacyCount} legacy photo record(s) had no stored Cloudinary ID and could not be identified for automatic cleanup; their photo IDs are in the removal/replacement audit record`);
  if (summary.pendingRecorded) notices.push(`${summary.pendingRecorded} private asset cleanup(s) failed and are recorded for manual retry`);
  if (summary.pendingUnrecorded) notices.push(`${summary.pendingUnrecorded} cleanup(s) failed and their pending audit could not be saved; the server log contains the opaque asset reference for recovery`);
  if (summary.skippedRecorded) notices.push(`${summary.skippedRecorded} asset cleanup(s) were skipped for ownership/reference safety and are recorded for review`);
  if (summary.skippedUnrecorded) notices.push(`${summary.skippedUnrecorded} asset cleanup(s) were skipped and the review audit could not be saved; the server log contains the opaque asset reference`);
  return notices.join(". ");
}

export async function uploadAnimalPhoto(
  animalId: string,
  _previousState: AnimalPhotoActionState,
  formData: FormData,
): Promise<AnimalPhotoActionState> {
  const access = await authorizeFarmPermission("animals.edit");
  if (!access.authorized) return failure("Only the farm OWNER can upload or replace animal photos.");
  if (!isUuid(animalId)) return failure("This animal could not be found in the active farm.");

  const { farm, user: actor } = access.context;
  let animal: { id: string; animalCode: string } | null;
  try {
    animal = await prisma.animal.findFirst({ where: animalFarmScope(access.context, animalId), select: { id: true, animalCode: true } });
  } catch {
    return failure("The animal photo could not be loaded. Try again later.");
  }
  if (!animal) return failure("This animal could not be found in the active farm.");

  const submitted = formData.get("photo");
  if (!(submitted instanceof File)) return failure("Choose a JPEG, PNG or WebP photo.", { photo: ["Choose an image file."] });
  if (submitted.size > MAX_ANIMAL_PHOTO_BYTES) return failure("The image is larger than the 5 MiB upload limit.", { photo: ["Choose an image no larger than 5 MiB."] });

  let sanitized;
  try {
    sanitized = await sanitizeAnimalPhoto({
      bytes: new Uint8Array(await submitted.arrayBuffer()),
      fileName: submitted.name,
      declaredMimeType: submitted.type,
    });
  } catch (error) {
    if (error instanceof AnimalPhotoValidationError) return failure(error.message, { photo: [error.message] });
    return failure("The selected image could not be validated.");
  }

  let uploaded: Awaited<ReturnType<typeof uploadSanitizedAnimalPhoto>>;
  try {
    uploaded = await uploadSanitizedAnimalPhoto({ image: sanitized, farmId: farm.id, animalId: animal.id });
  } catch (error) {
    return failure(error instanceof AnimalPhotoStorageError ? error.message : "The photo could not be uploaded securely.");
  }

  let previousPrimary: { publicIds: string[]; unidentifiedPhotoIds: string[] };
  try {
    previousPrimary = await prisma.$transaction(async (transaction) => {
      if (!(await lockAuthorizedAnimal(transaction, farm.id, animal.id))) throw new Error("Animal unavailable");
      const existing = await transaction.animalPhoto.findMany({
        where: { animalId: animal.id, isPrimary: true },
        select: { id: true, publicId: true },
      });
      await transaction.animalPhoto.deleteMany({ where: { id: { in: existing.map((photo) => photo.id) }, animalId: animal.id } });
      const photo = await transaction.animalPhoto.create({
        data: { animalId: animal.id, imageUrl: uploaded.imageUrl, publicId: uploaded.publicId, isPrimary: true, sortOrder: 0 },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: existing.length ? "ANIMAL_PHOTO_REPLACED" : "ANIMAL_PHOTO_UPLOADED",
          entityType: "AnimalPhoto",
          entityId: photo.id,
          details: {
            animalId: animal.id,
            animalCode: animal.animalCode,
            photoId: photo.id,
            previousPhotoIds: existing.map((entry) => entry.id),
            previousPublicIds: existing.flatMap((entry) => entry.publicId ? [entry.publicId] : []),
            unidentifiedLegacyPhotoIds: existing.flatMap((entry) => entry.publicId ? [] : [entry.id]),
            publicId: uploaded.publicId,
          },
        },
      });
      return {
        publicIds: existing.flatMap((entry) => entry.publicId ? [entry.publicId] : []),
        unidentifiedPhotoIds: existing.flatMap((entry) => entry.publicId ? [] : [entry.id]),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  } catch {
    // A transaction error can leave the commit outcome uncertain. Never delete the uploaded asset
    // until a fresh database check establishes that no AnimalPhoto row references it.
    const cleanup = await cleanupAssets({
      farmId: farm.id,
      actorUserId: actor.id,
      animalId: animal.id,
      publicIds: [uploaded.publicId],
      reason: "DATABASE_PERSISTENCE_OUTCOME_UNCONFIRMED",
    });
    revalidatePath(`/animals/${animal.id}`);
    const cleanupNotice = cleanupMessage(cleanup, 0);
    return failure(cleanup.deleted
      ? "The photo save outcome could not be confirmed. The unreferenced upload was removed; refresh the animal profile before trying again."
      : `The photo save outcome could not be confirmed. The upload was retained or cleanup could not be confirmed. ${cleanupNotice || "Check the server cleanup log before retrying."}`);
  }

  const cleanup = await cleanupAssets({
    farmId: farm.id,
    actorUserId: actor.id,
    animalId: animal.id,
    publicIds: previousPrimary.publicIds,
    reason: "REPLACED_PHOTO_CLEANUP_FAILED",
  });
  revalidatePath(`/animals/${animal.id}`);
  const cleanupNotice = cleanupMessage(cleanup, previousPrimary.unidentifiedPhotoIds.length);
  return {
    success: true,
    message: cleanupNotice ? `Animal photo saved. ${cleanupNotice}.` : "Animal photo saved successfully.",
  };
}

export async function removeAnimalPhoto(
  animalId: string,
  _previousState: AnimalPhotoActionState,
  _formData: FormData,
): Promise<AnimalPhotoActionState> {
  void _previousState;
  void _formData;
  const access = await authorizeFarmPermission("animals.edit");
  if (!access.authorized) return failure("Only the farm OWNER can remove animal photos.");
  if (!isUuid(animalId)) return failure("This animal could not be found in the active farm.");

  const { farm, user: actor } = access.context;
  try {
    const removed = await prisma.$transaction(async (transaction) => {
      if (!(await lockAuthorizedAnimal(transaction, farm.id, animalId))) return null;
      const photos = await transaction.animalPhoto.findMany({
        where: { animalId, isPrimary: true },
        select: { id: true, publicId: true },
      });
      if (!photos.length) return { removedCount: 0, publicIds: [] as string[], unidentifiedPhotoIds: [] as string[] };
      await transaction.animalPhoto.deleteMany({ where: { animalId, id: { in: photos.map((photo) => photo.id) }, isPrimary: true } });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "ANIMAL_PHOTO_REMOVED",
          entityType: "AnimalPhoto",
          entityId: photos[0].id,
          details: {
            animalId,
            removedPhotoIds: photos.map((photo) => photo.id),
            publicIds: photos.flatMap((photo) => photo.publicId ? [photo.publicId] : []),
            unidentifiedLegacyPhotoIds: photos.flatMap((photo) => photo.publicId ? [] : [photo.id]),
          },
        },
      });
      return {
        removedCount: photos.length,
        publicIds: photos.flatMap((photo) => photo.publicId ? [photo.publicId] : []),
        unidentifiedPhotoIds: photos.flatMap((photo) => photo.publicId ? [] : [photo.id]),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    if (removed === null) return failure("This animal could not be found in the active farm.");
    if (removed.removedCount === 0) return failure("This animal does not have a primary photo to remove.");
    const cleanup = await cleanupAssets({ farmId: farm.id, actorUserId: actor.id, animalId, publicIds: removed.publicIds, reason: "REMOVED_PHOTO_CLEANUP_FAILED" });
    revalidatePath(`/animals/${animalId}`);
    const cleanupNotice = cleanupMessage(cleanup, removed.unidentifiedPhotoIds.length);
    return {
      success: true,
      message: cleanupNotice ? `Animal photo reference removed. ${cleanupNotice}.` : "Animal photo removed.",
    };
  } catch {
    return failure("The animal photo could not be removed. No change was confirmed.");
  }
}
