/* eslint-disable @typescript-eslint/no-require-imports -- The repository's local runner mocks framework and storage modules at load time. */
import assert from "node:assert/strict";
import sharp from "sharp";

type StoredPhoto = { id: string; animalId: string; imageUrl: string; publicId: string | null; isPrimary: boolean; sortOrder: number };
type MockTransaction = {
  $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<Array<{ id: string }>>;
  animalPhoto: typeof photoDelegate;
  auditLog: { create: (input: { data: Record<string, unknown> }) => Promise<{ id: string }> };
};
const farmId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const state: {
  authorized: boolean;
  reason: string;
  role: "OWNER" | "OPERATOR";
  animalExists: boolean;
  photos: StoredPhoto[];
  audits: Record<string, unknown>[];
  actionAudits: Record<string, unknown>[];
  deleteCalls: string[];
  uploadCalls: unknown[];
  failCreate: boolean;
  failDelete: boolean;
  failCleanupAudit: boolean;
  failTransactionAudit: boolean;
  fetchCalls: string[];
  upstreamCalls: { url: string; redirect?: RequestRedirect }[];
  queryFarmIds: string[];
  queryLockCount: number;
  transactionOptions: unknown[];
} = {
  authorized: true, reason: "permission-denied", role: "OWNER", animalExists: true, photos: [], audits: [], actionAudits: [],
  deleteCalls: [], uploadCalls: [], failCreate: false, failDelete: false, failCleanupAudit: false, failTransactionAudit: false, fetchCalls: [], upstreamCalls: [], queryFarmIds: [], queryLockCount: 0, transactionOptions: [],
};

const authorization = {
  authorizeFarmPermission: async () => state.authorized
    ? { authorized: true, context: { farm: { id: farmId, name: "Test Farm" }, user: { id: userId, fullName: "Test Owner", email: "owner@example.invalid" }, role: state.role } }
    : { authorized: false, reason: state.reason },
  animalFarmScope: (_context: unknown, id: string) => ({ id, farmId }),
};

const photoDelegate = {
  findMany: async ({ where }: { where: { animalId: string; isPrimary?: boolean } }) => state.photos.filter((photo) =>
    photo.animalId === where.animalId && (where.isPrimary === undefined || photo.isPrimary === where.isPrimary),
  ).map(({ id, publicId }) => ({ id, publicId })),
  findFirst: async ({ where }: { where: { animalId?: string; publicId?: string; isPrimary?: boolean; imageUrl?: string } }) => state.photos.find((photo) =>
    (!where.animalId || photo.animalId === where.animalId) && (!where.publicId || photo.publicId === where.publicId) &&
    (where.isPrimary === undefined || photo.isPrimary === where.isPrimary) && (!where.imageUrl || photo.imageUrl === where.imageUrl),
  ) ?? null,
  deleteMany: async ({ where }: { where: { animalId: string; id?: { in: string[] }; isPrimary?: boolean } }) => {
    const before = state.photos.length;
    state.photos = state.photos.filter((photo) => photo.animalId !== where.animalId ||
      (where.id && !where.id.in.includes(photo.id)) || (where.isPrimary === true && !photo.isPrimary));
    return { count: before - state.photos.length };
  },
  create: async ({ data }: { data: Omit<StoredPhoto, "id"> }) => {
    if (state.failCreate) throw new Error("private mocked database failure");
    const photo = { ...data, id: `photo-${state.photos.length + 1}` };
    state.photos.push(photo);
    return { id: photo.id };
  },
};

const prisma = {
  animal: {
    findFirst: async ({ where }: { where: { id: string; farmId: string } }) => {
      state.queryFarmIds.push(where.farmId);
      return state.animalExists && where.id === animalId && where.farmId === farmId ? { id: animalId, animalCode: "TEST-01" } : null;
    },
  },
  animalPhoto: photoDelegate,
  auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => {
    if (state.failCleanupAudit) throw new Error("private mocked pending audit failure");
    state.actionAudits.push(data);
    return { id: `audit-${state.actionAudits.length}` };
  } },
  $transaction: async <T>(callback: (transaction: MockTransaction) => Promise<T>, options: unknown) => {
    state.transactionOptions.push(options);
    const photosBefore = structuredClone(state.photos);
    const auditsBefore = state.audits.length;
    const transaction = {
      $queryRaw: async () => { state.queryLockCount++; return [{ id: animalId }]; },
      animalPhoto: photoDelegate,
      auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => {
        if (state.failTransactionAudit) throw new Error("private mocked transaction audit failure");
        state.audits.push(data);
        return { id: `audit-${state.audits.length}` };
      } },
    };
    try {
      return await callback(transaction);
    } catch (error) {
      state.photos = photosBefore;
      state.audits.length = auditsBefore;
      throw error;
    }
  },
};

const storage = {
  AnimalPhotoStorageError: class extends Error {},
  animalPhotoPublicIdBelongsTo: (publicId: string, expectedFarmId: string, expectedAnimalId: string) => publicId.startsWith(`animal-photos/${expectedFarmId}/${expectedAnimalId}/`),
  uploadSanitizedAnimalPhoto: async (input: unknown) => {
    state.uploadCalls.push(input);
    return { publicId: `animal-photos/${farmId}/${animalId}/44444444-4444-4444-8444-444444444444`, imageUrl: `/api/animals/${animalId}/photo/jpeg` };
  },
  deleteAnimalPhotoAsset: async (publicId: string) => {
    if (state.failDelete) throw new Error("private mocked Cloudinary failure");
    state.deleteCalls.push(publicId);
  },
  animalPhotoProxyPath: (id: string, format: string) => `/api/animals/${id}/photo/${format}`,
  createAuthenticatedAnimalPhotoFetchUrl: (publicId: string, expectedFarmId: string, expectedAnimalId: string, format: string) => {
    assert.equal(expectedFarmId, farmId);
    assert.equal(expectedAnimalId, animalId);
    const url = `https://private.cloudinary.invalid/${encodeURIComponent(publicId)}?format=${format}&signature=server-only`;
    state.fetchCalls.push(url);
    return url;
  },
};

const originalLoad = require("node:module")._load as (...args: unknown[]) => unknown;
require("node:module")._load = function (request: string, ...args: unknown[]) {
  if (request === "server-only") return {};
  if (request === "@/backend/auth/authorization") return authorization;
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "@/backend/animals/photo-storage") return storage;
  if (request === "@/backend/animals/photo-validation") return { sanitizeAnimalPhoto: async () => ({ buffer: Buffer.from("sanitized"), format: "jpeg", contentType: "image/jpeg", width: 1, height: 1 }), MAX_ANIMAL_PHOTO_BYTES: 5 * 1024 * 1024, AnimalPhotoStorageError: class extends Error {}, AnimalPhotoValidationError: class extends Error {} };
  if (request === "@/backend/animals/queries") return {};
  if (request === "@/backend/milk/queries" || request === "@/backend/health/queries") return {};
  if (request === "next/cache") return { revalidatePath: () => undefined };
  return originalLoad.call(this, request, ...args);
};

const actions = require("@/backend/animals/photo-actions") as typeof import("@/backend/animals/photo-actions");
const route = require("../../app/api/animals/[animalId]/photo/[format]/route") as typeof import("../../app/api/animals/[animalId]/photo/[format]/route");
require("node:module")._load = originalLoad;

function reset() {
  Object.assign(state, {
    authorized: true, reason: "permission-denied", role: "OWNER", animalExists: true, photos: [], audits: [], actionAudits: [],
    deleteCalls: [], uploadCalls: [], failCreate: false, failDelete: false, failCleanupAudit: false, failTransactionAudit: false, fetchCalls: [], upstreamCalls: [], queryFarmIds: [], queryLockCount: 0, transactionOptions: [],
  });
}

async function photoFile() {
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 10, g: 20, b: 30 } } }).jpeg().toBuffer();
  return new File([image], "cow.jpg", { type: "image/jpeg" });
}

export async function runAnimalPhotoWorkflowTests() {
  reset();
  const form = new FormData();
  form.set("photo", await photoFile());
  const created = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(created.success, true, "OWNER can upload a primary photo");
  assert.equal(state.photos.filter((photo) => photo.isPrimary).length, 1);
  assert.equal(state.queryFarmIds.every((id) => id === farmId), true, "animal checks use the authorized farm");
  assert.equal(state.queryLockCount, 1, "primary-photo mutation locks the farm-scoped animal row");
  assert.equal(state.transactionOptions.length, 1);
  assert.deepEqual(state.transactionOptions[0], { isolationLevel: "ReadCommitted" });
  assert.equal(state.audits[0].action, "ANIMAL_PHOTO_UPLOADED");

  reset();
  state.authorized = false;
  state.reason = "permission-denied";
  const denied = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(denied.success, false, "OPERATOR direct upload action is denied");
  assert.equal(state.uploadCalls.length, 0);
  const deniedRemoval = await actions.removeAnimalPhoto(animalId, { success: false, message: "" }, new FormData());
  assert.equal(deniedRemoval.success, false, "OPERATOR direct removal action is denied");
  assert.equal(state.photos.length, 0);

  reset();
  state.animalExists = false;
  const foreign = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(foreign.success, false, "a foreign-farm animal cannot be uploaded to");
  assert.equal(state.uploadCalls.length, 0);

  reset();
  state.photos = [{ id: "old-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: `animal-photos/${farmId}/${animalId}/55555555-5555-4555-8555-555555555555`, isPrimary: true, sortOrder: 0 }];
  const replaced = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(replaced.success, true, "OWNER can replace the primary photo");
  assert.equal(state.photos.filter((photo) => photo.isPrimary).length, 1, "replacement leaves exactly one primary photo");
  assert.equal(state.deleteCalls.length, 1, "previous authenticated asset is removed after persistence");
  assert.equal(state.audits[0].action, "ANIMAL_PHOTO_REPLACED");

  reset();
  state.photos = [{ id: "old-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: `animal-photos/${farmId}/${animalId}/55555555-5555-4555-8555-555555555555`, isPrimary: true, sortOrder: 0 }];
  const removed = await actions.removeAnimalPhoto(animalId, { success: false, message: "" }, new FormData());
  assert.equal(removed.success, true, "OWNER can remove the primary photo");
  assert.equal(state.photos.filter((photo) => photo.isPrimary).length, 0);
  assert.equal(state.audits[0].action, "ANIMAL_PHOTO_REMOVED");
  assert.equal(state.deleteCalls.length, 1, "database reference is removed before Cloudinary cleanup");

  reset();
  state.photos = [{ id: "legacy-photo", animalId, imageUrl: "https://legacy.invalid/cow.jpg", publicId: null, isPrimary: true, sortOrder: 0 }];
  const removedLegacy = await actions.removeAnimalPhoto(animalId, { success: false, message: "" }, new FormData());
  assert.equal(removedLegacy.success, true, "committed removal of a legacy row with null publicId is reported as success");
  assert.match(removedLegacy.message, /could not be identified for automatic cleanup/i);
  assert.equal(state.photos.length, 0);
  assert.deepEqual(state.audits[0].details && (state.audits[0].details as Record<string, unknown>).unidentifiedLegacyPhotoIds, ["legacy-photo"]);
  assert.equal(state.deleteCalls.length, 0, "no Cloudinary deletion is attempted without an asset ID");

  reset();
  const legacyCompanionPublicId = `animal-photos/${farmId}/${animalId}/88888888-8888-4888-8888-888888888888`;
  state.photos = [
    { id: "legacy-photo", animalId, imageUrl: "https://legacy.invalid/cow.jpg", publicId: null, isPrimary: true, sortOrder: 0 },
    { id: "known-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: legacyCompanionPublicId, isPrimary: true, sortOrder: 1 },
  ];
  const replacedLegacy = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(replacedLegacy.success, true, "legacy row replacement is reported as committed");
  assert.match(replacedLegacy.message, /could not be identified for automatic cleanup/i);
  assert.equal(state.photos.filter((photo) => photo.isPrimary).length, 1);
  const replacementDetails = state.audits[0].details as Record<string, unknown>;
  assert.deepEqual(replacementDetails.previousPhotoIds, ["legacy-photo", "known-photo"]);
  assert.deepEqual(replacementDetails.previousPublicIds, [legacyCompanionPublicId]);
  assert.deepEqual(replacementDetails.unidentifiedLegacyPhotoIds, ["legacy-photo"]);

  reset();
  const sharedPublicId = `animal-photos/${farmId}/${animalId}/55555555-5555-4555-8555-555555555555`;
  state.photos = [
    { id: "old-primary", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: sharedPublicId, isPrimary: true, sortOrder: 0 },
    { id: "shared-gallery", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: sharedPublicId, isPrimary: false, sortOrder: 1 },
  ];
  const duplicateReference = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(duplicateReference.success, true);
  assert.equal(state.deleteCalls.length, 0, "asset is not deleted while another photo row references the ID");
  assert.equal(state.actionAudits[0].action, "ANIMAL_PHOTO_CLEANUP_SKIPPED");
  assert.match(duplicateReference.message, /still referenced|reference safety/i);

  for (const [mismatchedFarmId, mismatchedAnimalId] of [
    ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", animalId],
    [farmId, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
  ]) {
    reset();
    state.photos = [{
      id: "mismatched-primary", animalId, imageUrl: `/api/animals/${animalId}/photo/png`,
      publicId: `animal-photos/${mismatchedFarmId}/${mismatchedAnimalId}/55555555-5555-4555-8555-555555555555`, isPrimary: true, sortOrder: 0,
    }];
    const mismatch = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
    assert.equal(mismatch.success, true);
    assert.equal(state.deleteCalls.length, 0, "a stored asset ID with mismatched farm or animal components is not deleted");
    assert.equal(state.actionAudits[0].action, "ANIMAL_PHOTO_CLEANUP_SKIPPED");
  }

  reset();
  state.failCreate = true;
  const persistenceFailure = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(persistenceFailure.success, false);
  assert.equal(state.deleteCalls.length, 1, "new asset is cleaned up after a database persistence failure");

  reset();
  state.failCreate = true;
  state.failDelete = true;
  const persistenceAndCleanupFailure = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(persistenceAndCleanupFailure.success, false);
  assert.match(persistenceAndCleanupFailure.message, /could not be confirmed/i);
  assert.equal(state.actionAudits[0].action, "ANIMAL_PHOTO_CLEANUP_PENDING", "failed upload cleanup is durably tracked when audit persistence works");

  reset();
  state.failCreate = true;
  state.failDelete = true;
  state.failCleanupAudit = true;
  const originalConsoleForUpload = console.error;
  const uploadCleanupLogs: unknown[][] = [];
  console.error = (...values: unknown[]) => { uploadCleanupLogs.push(values); };
  let untrackedUploadCleanup: Awaited<ReturnType<typeof actions.uploadAnimalPhoto>>;
  try {
    untrackedUploadCleanup = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  } finally {
    console.error = originalConsoleForUpload;
  }
  assert.equal(untrackedUploadCleanup.success, false);
  assert.match(untrackedUploadCleanup.message, /pending audit could not be saved/i);
  assert.equal(state.actionAudits.length, 0);
  assert.equal(JSON.stringify(uploadCleanupLogs).includes("animal-photos/"), true, "safe operational logs preserve the opaque asset reference when audit persistence fails");
  assert.equal(JSON.stringify(uploadCleanupLogs).includes("signature="), false);

  reset();
  state.photos = [{ id: "original-primary", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: `animal-photos/${farmId}/${animalId}/55555555-5555-4555-8555-555555555555`, isPrimary: true, sortOrder: 0 }];
  state.failTransactionAudit = true;
  const auditFailure = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  assert.equal(auditFailure.success, false, "audit failure aborts the photo mutation");
  assert.equal(state.photos.length, 1);
  assert.equal(state.photos[0].id, "original-primary", "mock transaction rollback preserves the old photo row");
  assert.equal(state.audits.length, 0);
  assert.equal(state.deleteCalls.length, 1, "unreferenced uploaded asset is cleaned after transactional audit failure");

  reset();
  state.uploadCalls.length = 0;
  const originalUploader = storage.uploadSanitizedAnimalPhoto;
  storage.uploadSanitizedAnimalPhoto = async () => { throw new Error("private mocked upload failure"); };
  const uploadFailure = await actions.uploadAnimalPhoto(animalId, { success: false, message: "" }, form);
  storage.uploadSanitizedAnimalPhoto = originalUploader;
  assert.equal(uploadFailure.success, false, "Cloudinary upload failures return a safe error");
  assert.equal(state.photos.length, 0);

  reset();
  state.photos = [{ id: "old-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/png`, publicId: `animal-photos/${farmId}/${animalId}/55555555-5555-4555-8555-555555555555`, isPrimary: true, sortOrder: 0 }];
  state.failDelete = true;
  state.failCleanupAudit = true;
  const originalConsoleError = console.error;
  const cleanupLogs: unknown[][] = [];
  console.error = (...values: unknown[]) => { cleanupLogs.push(values); };
  let cleanupFailure: Awaited<ReturnType<typeof actions.removeAnimalPhoto>>;
  try {
    cleanupFailure = await actions.removeAnimalPhoto(animalId, { success: false, message: "" }, new FormData());
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(cleanupFailure.success, true, "record removal is not reversed by Cloudinary cleanup failure");
  assert.match(cleanupFailure.message, /audit could not be saved/i, "the action does not claim pending cleanup was durably tracked");
  assert.equal(state.actionAudits.length, 0);
  assert.equal(cleanupLogs.length, 1);
  assert.match(String(cleanupLogs[0][0]), /tracking could not be persisted/i);
  assert.equal(JSON.stringify(cleanupLogs).includes("signature="), false, "cleanup logs never contain signed URLs");

  reset();
  state.authorized = false;
  state.reason = "anonymous";
  const anonymous = await route.GET(new Request("https://farm.invalid/api/photo"), { params: Promise.resolve({ animalId, format: "jpeg" }) });
  assert.equal(anonymous.status, 401, "anonymous photo delivery is rejected");
  assert.equal(state.fetchCalls.length, 0);

  reset();
  state.role = "OPERATOR";
  state.photos = [{ id: "private-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/jpeg`, publicId: `animal-photos/${farmId}/${animalId}/66666666-6666-4666-8666-666666666666`, isPrimary: true, sortOrder: 0 }];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    state.upstreamCalls.push({ url: String(input), redirect: init?.redirect });
    if (state.upstreamCalls.length === 1) {
      return new Response(null, { status: 302, headers: { Location: "https://private.cloudinary.invalid/redirected?signature=server-only" } });
    }
    return new Response(Buffer.from("synthetic image bytes"), { status: 200, headers: { "Content-Type": "image/jpeg" } });
  };
  try {
    const delivered = await route.GET(new Request("https://farm.invalid/photo"), { params: Promise.resolve({ animalId, format: "jpeg" }) });
    assert.equal(delivered.status, 200, "OPERATOR can view the private image through the app route");
    assert.equal(delivered.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.equal(delivered.headers.get("x-content-type-options"), "nosniff");
    assert.equal(delivered.headers.get("content-type"), "image/jpeg");
    assert.equal(await delivered.text(), "synthetic image bytes");
    assert.equal(state.fetchCalls.length, 1, "server retrieves a signed authenticated Cloudinary URL");
    assert.equal(state.fetchCalls[0].includes("signature=server-only"), true);
    assert.equal(state.upstreamCalls.length, 2, "same-origin Cloudinary redirect is followed through the server fetch");
    assert.equal(state.upstreamCalls.every((call) => call.redirect === "manual"), true);
    assert.equal(delivered.headers.get("location"), null, "the browser is never redirected to the signed URL");
  } finally {
    globalThis.fetch = originalFetch;
  }

  reset();
  state.photos = [{ id: "private-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/jpeg`, publicId: `animal-photos/${farmId}/${animalId}/77777777-7777-4777-8777-777777777777`, isPrimary: true, sortOrder: 0 }];
  const originalRedirectFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    state.upstreamCalls.push({ url: "private-request", redirect: init?.redirect });
    return new Response(null, { status: 302, headers: { Location: "https://attacker.invalid/private-image" } });
  };
  try {
    const rejectedRedirect = await route.GET(new Request("https://farm.invalid/photo"), { params: Promise.resolve({ animalId, format: "jpeg" }) });
    assert.equal(rejectedRedirect.status, 502, "cross-origin Cloudinary redirects fail closed");
    assert.equal(state.upstreamCalls.length, 1, "the route never follows an unexpected destination");
  } finally {
    globalThis.fetch = originalRedirectFetch;
  }

  reset();
  const invalidFormat = await route.GET(new Request("https://farm.invalid/photo"), { params: Promise.resolve({ animalId, format: "svg" }) });
  assert.equal(invalidFormat.status, 404, "unsupported photo formats fail closed");
  assert.equal(state.queryFarmIds.length, 0);

  reset();
  state.animalExists = false;
  const crossFarmRead = await route.GET(new Request("https://farm.invalid/photo"), { params: Promise.resolve({ animalId, format: "jpeg" }) });
  assert.equal(crossFarmRead.status, 404, "photo route does not expose a foreign-farm animal");
  assert.equal(state.fetchCalls.length, 0);

  reset();
  state.photos = [{ id: "private-photo", animalId, imageUrl: `/api/animals/${animalId}/photo/jpeg`, publicId: null, isPrimary: true, sortOrder: 0 }];
  const missingReference = await route.GET(new Request("https://farm.invalid/photo"), { params: Promise.resolve({ animalId, format: "jpeg" }) });
  assert.equal(missingReference.status, 404, "missing private photo references fail closed");
  assert.equal(state.fetchCalls.length, 0);
}
