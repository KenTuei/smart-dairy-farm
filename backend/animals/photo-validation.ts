import "server-only";
import sharp from "sharp";

export const MAX_ANIMAL_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_ANIMAL_PHOTO_DIMENSION = 6_000;
export const MAX_ANIMAL_PHOTO_PIXELS = 20_000_000;

const acceptedFormats = {
  jpeg: { mimeType: "image/jpeg", extensions: [".jpg", ".jpeg"] },
  png: { mimeType: "image/png", extensions: [".png"] },
  webp: { mimeType: "image/webp", extensions: [".webp"] },
} as const;

export type AnimalPhotoFormat = keyof typeof acceptedFormats;
export type SanitizedAnimalPhoto = {
  buffer: Buffer;
  format: AnimalPhotoFormat;
  contentType: (typeof acceptedFormats)[AnimalPhotoFormat]["mimeType"];
  width: number;
  height: number;
};

export class AnimalPhotoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnimalPhotoValidationError";
  }
}

export async function sanitizeAnimalPhoto(input: {
  bytes: Uint8Array;
  fileName: string;
  declaredMimeType: string;
}): Promise<SanitizedAnimalPhoto> {
  if (input.bytes.byteLength === 0) throw new AnimalPhotoValidationError("Choose an image file to upload.");
  if (input.bytes.byteLength > MAX_ANIMAL_PHOTO_BYTES) {
    throw new AnimalPhotoValidationError("The image is larger than the 5 MiB upload limit.");
  }

  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    metadata = await sharp(input.bytes, {
      failOn: "error",
      limitInputPixels: MAX_ANIMAL_PHOTO_DIMENSION * MAX_ANIMAL_PHOTO_DIMENSION,
      sequentialRead: true,
    }).metadata();
  } catch {
    throw new AnimalPhotoValidationError("The selected file is not a valid supported image.");
  }

  const detectedFormat = metadata.format;
  if (detectedFormat !== "jpeg" && detectedFormat !== "png" && detectedFormat !== "webp") {
    throw new AnimalPhotoValidationError("Use a JPEG, PNG or WebP image.");
  }
  const format: AnimalPhotoFormat = detectedFormat;
  const expected = acceptedFormats[format];
  const extension = input.fileName.slice(input.fileName.lastIndexOf(".")).toLocaleLowerCase("en");
  if (input.declaredMimeType.toLocaleLowerCase("en") !== expected.mimeType || !expected.extensions.some((allowed) => allowed === extension)) {
    throw new AnimalPhotoValidationError("The file extension and image type must match the actual JPEG, PNG or WebP contents.");
  }

  const { width, height } = metadata;
  if (!width || !height) throw new AnimalPhotoValidationError("The image dimensions could not be verified.");
  if (width > MAX_ANIMAL_PHOTO_DIMENSION || height > MAX_ANIMAL_PHOTO_DIMENSION) {
    throw new AnimalPhotoValidationError("Image width and height must each be no more than 6000 pixels.");
  }
  if (width * height > MAX_ANIMAL_PHOTO_PIXELS) {
    throw new AnimalPhotoValidationError("The decoded image cannot exceed 20 megapixels.");
  }

  try {
    const pipeline = sharp(input.bytes, {
      failOn: "error",
      limitInputPixels: MAX_ANIMAL_PHOTO_PIXELS,
      sequentialRead: true,
    }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true });
    const buffer = format === "jpeg"
      ? await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer()
      : format === "png"
        ? await pipeline.png({ compressionLevel: 9 }).toBuffer()
        : await pipeline.webp({ quality: 88 }).toBuffer();
    return { buffer, format, contentType: expected.mimeType, width, height };
  } catch {
    throw new AnimalPhotoValidationError("The image could not be safely decoded and sanitized.");
  }
}
