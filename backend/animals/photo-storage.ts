import "server-only";
import { randomUUID } from "node:crypto";
import { PassThrough, type Readable, type Writable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import type { SanitizedAnimalPhoto } from "@/backend/animals/photo-validation";

export type CloudinaryEnvironment = {
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
};

export class AnimalPhotoStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnimalPhotoStorageError";
  }
}

export function resolveCloudinaryConfiguration(environment: CloudinaryEnvironment) {
  const cloudName = environment.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = environment.CLOUDINARY_API_KEY?.trim();
  const apiSecret = environment.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new AnimalPhotoStorageError("Cloudinary photo storage is not configured on the server.");
  }
  if (!/^[A-Za-z0-9_-]{1,255}$/.test(cloudName) || !/^[A-Za-z0-9_-]{1,128}$/.test(apiKey) || /\s/.test(apiSecret)) {
    throw new AnimalPhotoStorageError("Cloudinary photo storage configuration is invalid.");
  }
  return { cloudName, apiKey, apiSecret };
}

function configureCloudinary() {
  const configuration = resolveCloudinaryConfiguration({
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  });
  cloudinary.config({
    cloud_name: configuration.cloudName,
    api_key: configuration.apiKey,
    api_secret: configuration.apiSecret,
    secure: true,
  });
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function pipeAnimalPhotoUploadStream(
  source: Readable,
  destination: Writable,
  registerCompletion: (complete: (error?: unknown, response?: { public_id: string }) => void) => void,
): Promise<{ public_id: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      source.removeListener("error", onStreamError);
      destination.removeListener("error", onStreamError);
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      source.unpipe(destination);
      source.destroy();
      destination.destroy();
      reject(new AnimalPhotoStorageError("Cloudinary could not store the animal photo."));
    };
    const onStreamError = () => fail();
    const complete = (error?: unknown, response?: { public_id: string }) => {
      if (settled) return;
      if (error || !response?.public_id) return fail();
      settled = true;
      cleanup();
      resolve(response);
    };

    source.on("error", onStreamError);
    destination.on("error", onStreamError);
    try {
      registerCompletion(complete);
      source.pipe(destination);
    } catch {
      fail();
    }
  });
}

export async function uploadSanitizedAnimalPhoto(input: {
  image: SanitizedAnimalPhoto;
  farmId: string;
  animalId: string;
}): Promise<{ publicId: string; imageUrl: string }> {
  configureCloudinary();
  if (!isUuid(input.farmId) || !isUuid(input.animalId)) {
    throw new AnimalPhotoStorageError("The animal photo storage target is invalid.");
  }

  const publicId = `animal-photos/${input.farmId}/${input.animalId}/${randomUUID()}`;
  try {
    let completeUpload: ((error?: unknown, response?: { public_id: string }) => void) | undefined;
    const upload = cloudinary.uploader.upload_stream({
      resource_type: "image",
      type: "authenticated",
      public_id: publicId,
      overwrite: false,
      format: input.image.format,
    }, (error, response) => completeUpload?.(error, response ? { public_id: response.public_id } : undefined));
    const source = new PassThrough();
    const resultPromise = pipeAnimalPhotoUploadStream(source, upload, (complete) => {
      completeUpload = complete;
    });
    source.end(input.image.buffer);
    const result = await resultPromise;
    return { publicId: result.public_id, imageUrl: animalPhotoProxyPath(input.animalId, input.image.format) };
  } catch (error) {
    if (error instanceof AnimalPhotoStorageError) throw error;
    throw new AnimalPhotoStorageError("Cloudinary could not store the animal photo.");
  }
}

export function animalPhotoProxyPath(animalId: string, format: SanitizedAnimalPhoto["format"]): string {
  if (!isUuid(animalId)) throw new AnimalPhotoStorageError("The animal photo storage target is invalid.");
  return `/api/animals/${animalId}/photo/${format}`;
}

export function createAuthenticatedAnimalPhotoFetchUrl(
  publicId: string,
  farmId: string,
  animalId: string,
  format: SanitizedAnimalPhoto["format"],
): string {
  configureCloudinary();
  if (!animalPhotoPublicIdBelongsTo(publicId, farmId, animalId)) {
    throw new AnimalPhotoStorageError("The stored animal photo reference is invalid.");
  }
  return cloudinary.url(publicId, {
    resource_type: "image",
    type: "authenticated",
    secure: true,
    sign_url: true,
    format,
  });
}

export function animalPhotoPublicIdBelongsTo(publicId: string, farmId: string, animalId: string): boolean {
  return isUuid(farmId) && isUuid(animalId) &&
    new RegExp(`^animal-photos/${farmId}/${animalId}/[0-9a-f-]{36}$`, "i").test(publicId);
}

export async function deleteAnimalPhotoAsset(publicId: string, farmId: string, animalId: string): Promise<void> {
  configureCloudinary();
  if (!animalPhotoPublicIdBelongsTo(publicId, farmId, animalId)) {
    throw new AnimalPhotoStorageError("The stored animal photo reference is invalid.");
  }
  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: "image",
      type: "authenticated",
      invalidate: true,
    });
    if (result.result !== "ok" && result.result !== "not found") throw new Error("Cloudinary delete failed.");
  } catch {
    throw new AnimalPhotoStorageError("Cloudinary could not remove the animal photo asset.");
  }
}
