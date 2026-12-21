/* eslint-disable @typescript-eslint/no-require-imports -- The project runner mocks the server-only Cloudinary SDK at the module boundary. */
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import sharp from "sharp";
import { AnimalPhotoValidationError, MAX_ANIMAL_PHOTO_BYTES, sanitizeAnimalPhoto } from "@/backend/animals/photo-validation";

type UploadOptions = Record<string, unknown>;
const state: { configured?: Record<string, unknown>; uploadOptions?: UploadOptions; urlOptions?: Record<string, unknown>; destroyCalls: unknown[][]; mockFailure?: boolean; streamFailure?: boolean } = { destroyCalls: [] };
const cloudinaryMock = {
  config: (value: Record<string, unknown>) => { state.configured = value; },
  url: (publicId: string, options: Record<string, unknown>) => {
    state.urlOptions = options;
    return `https://private.cloudinary.invalid/${publicId}?signed=synthetic`;
  },
  uploader: {
    upload_stream: (options: UploadOptions, callback: (error: Error | null, response?: { public_id: string }) => void) => {
      state.uploadOptions = options;
      const stream = new PassThrough();
      if (state.streamFailure) {
        queueMicrotask(() => stream.destroy(new Error("private mock stream failure")));
      } else {
        stream.on("finish", () => queueMicrotask(() => callback(state.mockFailure ? new Error("private mock failure") : null, { public_id: String(options.public_id) })));
      }
      return stream;
    },
    destroy: async (...args: unknown[]) => { state.destroyCalls.push(args); return { result: "ok" }; },
  },
};

const originalLoad = require("node:module")._load as (...args: unknown[]) => unknown;
require("node:module")._load = function (request: string, ...args: unknown[]) {
  if (request === "cloudinary") return { v2: cloudinaryMock };
  if (request === "server-only") return {};
  return originalLoad.call(this, request, ...args);
};
const storage = require("@/backend/animals/photo-storage") as typeof import("@/backend/animals/photo-storage");
require("node:module")._load = originalLoad;

const farmId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const imageFrom = async (format: "jpeg" | "png" | "webp", width = 4, height = 3) => {
  const source = sharp({ create: { width, height, channels: 3, background: { r: 80, g: 120, b: 90 } } });
  return format === "jpeg" ? source.jpeg().toBuffer() : format === "png" ? source.png().toBuffer() : source.webp().toBuffer();
};

export async function runAnimalPhotoFoundationTests() {
  for (const [format, fileName, mimeType] of [
    ["jpeg", "cow.jpg", "image/jpeg"], ["png", "cow.png", "image/png"], ["webp", "cow.webp", "image/webp"],
  ] as const) {
    const sanitized = await sanitizeAnimalPhoto({ bytes: await imageFrom(format), fileName, declaredMimeType: mimeType });
    assert.equal(sanitized.format, format);
    assert.equal(sanitized.contentType, mimeType);
    const decoded = await sharp(sanitized.buffer).metadata();
    assert.equal(decoded.format, format);
    assert.equal(decoded.width, 4);
    assert.equal(decoded.height, 3);
  }

  const validJpeg = await imageFrom("jpeg");
  await assert.rejects(() => sanitizeAnimalPhoto({ bytes: validJpeg, fileName: "cow.jpg", declaredMimeType: "image/png" }), AnimalPhotoValidationError);
  await assert.rejects(() => sanitizeAnimalPhoto({ bytes: validJpeg, fileName: "cow.png", declaredMimeType: "image/jpeg" }), AnimalPhotoValidationError);
  await assert.rejects(() => sanitizeAnimalPhoto({ bytes: Buffer.from("not an image"), fileName: "cow.jpg", declaredMimeType: "image/jpeg" }), AnimalPhotoValidationError);
  await assert.rejects(() => sanitizeAnimalPhoto({ bytes: Buffer.alloc(MAX_ANIMAL_PHOTO_BYTES + 1), fileName: "large.jpg", declaredMimeType: "image/jpeg" }), /5 MiB/);
  await assert.rejects(async () => sanitizeAnimalPhoto({ bytes: await imageFrom("png", 6001, 1), fileName: "wide.png", declaredMimeType: "image/png" }), /6000 pixels/);
  await assert.rejects(async () => sanitizeAnimalPhoto({ bytes: await imageFrom("webp", 5000, 5000), fileName: "pixels.webp", declaredMimeType: "image/webp" }), /20 megapixels/);

  const withExif = await sharp({ create: { width: 4, height: 3, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .withExif({ IFD0: { Artist: "synthetic test" } }).jpeg().toBuffer();
  const stripped = await sanitizeAnimalPhoto({ bytes: withExif, fileName: "metadata.jpg", declaredMimeType: "image/jpeg" });
  assert.equal((await sharp(stripped.buffer).metadata()).exif, undefined, "re-encoding strips EXIF metadata");

  assert.throws(() => storage.resolveCloudinaryConfiguration({}), /not configured/);
  assert.throws(() => storage.resolveCloudinaryConfiguration({ CLOUDINARY_CLOUD_NAME: "bad/name", CLOUDINARY_API_KEY: "key", CLOUDINARY_API_SECRET: "secret" }), /configuration is invalid/);
  assert.deepEqual(storage.resolveCloudinaryConfiguration({ CLOUDINARY_CLOUD_NAME: "farm-cloud", CLOUDINARY_API_KEY: "12345", CLOUDINARY_API_SECRET: "test-secret" }), {
    cloudName: "farm-cloud", apiKey: "12345", apiSecret: "test-secret",
  });

  const cloudinaryKeys = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const;
  const originalEnvironment = Object.fromEntries(cloudinaryKeys.map((key) => [key, process.env[key]]));
  try {
    process.env.CLOUDINARY_CLOUD_NAME = "farm-cloud";
    process.env.CLOUDINARY_API_KEY = "12345";
    process.env.CLOUDINARY_API_SECRET = "synthetic-test-secret";
    state.mockFailure = false;
    const sanitized = await sanitizeAnimalPhoto({ bytes: validJpeg, fileName: "cow.jpg", declaredMimeType: "image/jpeg" });
    const uploaded = await storage.uploadSanitizedAnimalPhoto({ image: sanitized, farmId, animalId });
    assert.equal(state.uploadOptions?.type, "authenticated", "uploads never fall back to public delivery");
    assert.equal(state.uploadOptions?.resource_type, "image");
    assert.equal(uploaded.imageUrl, `/api/animals/${animalId}/photo/jpeg`, "the adapter returns only the same-origin protected route, not a Cloudinary bearer URL");
    assert.equal(state.configured?.secure, true);
    const privateFetchUrl = storage.createAuthenticatedAnimalPhotoFetchUrl(uploaded.publicId, farmId, animalId, "jpeg");
    assert.equal(state.urlOptions?.type, "authenticated");
    assert.equal(state.urlOptions?.sign_url, true);
    assert.notEqual(uploaded.imageUrl, privateFetchUrl, "the signed private fetch URL is not stored as browser-facing imageUrl");
    assert.equal(uploaded.imageUrl, storage.animalPhotoProxyPath(animalId, "jpeg"));
    await storage.deleteAnimalPhotoAsset(uploaded.publicId, farmId, animalId);
    assert.equal((state.destroyCalls[0]?.[1] as Record<string, unknown>)?.type, "authenticated");
    await assert.rejects(() => storage.deleteAnimalPhotoAsset(uploaded.publicId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", animalId), /invalid/);
    assert.throws(() => storage.createAuthenticatedAnimalPhotoFetchUrl(uploaded.publicId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", animalId, "jpeg"), /invalid/);
    assert.equal(storage.animalPhotoPublicIdBelongsTo(uploaded.publicId, farmId, animalId), true);
    assert.equal(storage.animalPhotoPublicIdBelongsTo(uploaded.publicId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", animalId), false);
    state.mockFailure = true;
    await assert.rejects(() => storage.uploadSanitizedAnimalPhoto({ image: sanitized, farmId, animalId }), /could not store/);
    state.mockFailure = false;
    state.streamFailure = true;
    await assert.rejects(() => storage.uploadSanitizedAnimalPhoto({ image: sanitized, farmId, animalId }), /could not store/);
    state.streamFailure = false;

    const source = new PassThrough();
    const destination = new PassThrough();
    const sourceFailure = storage.pipeAnimalPhotoUploadStream(source, destination, () => undefined);
    source.destroy(new Error("private mock source failure"));
    await assert.rejects(sourceFailure, /could not store/);

    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    await assert.rejects(() => storage.uploadSanitizedAnimalPhoto({ image: sanitized, farmId, animalId }), /not configured/);
  } finally {
    for (const key of cloudinaryKeys) {
      const value = originalEnvironment[key];
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}
