"use server";

import { randomUUID } from "node:crypto";
import { ImportRowStatus, ImportStatus, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/backend/db/prisma";
import {
  authorizationFailureMessage,
  authorizeFarmPermission,
  importBatchFarmScope,
  importConfirmationAttribution,
  importUploadAttribution,
} from "@/backend/auth/authorization";
import { animalCodeKey, animalImportColumns, issueData, parseAnimalImportFile, validateAnimalImportRows, type AnimalImportRaw } from "@/backend/animals/bulk-import";
import { isActiveIdentifierUniqueViolation } from "@/backend/animals/identifier-constraint";
import { lockBreedCatalogue } from "@/backend/animals/breed-catalogue-lock";
import { confirmationFailureResult } from "@/backend/animals/bulk-import-outcome";

export type ImportActionState = {
  success: boolean;
  message: string;
  batchId?: string;
  totalRows?: number;
  validRows?: number;
  invalidRows?: number;
  duplicateRows?: number;
};

export type ConfirmImportState = {
  success: boolean;
  message: string;
  importedRows?: number;
  skippedRows?: number;
  requiresNewPreview?: boolean;
};

const batchIdSchema = z.uuid();
const jsonRaw = (value: Prisma.JsonValue): AnimalImportRaw | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!animalImportColumns.every((column) => typeof raw[column] === "string")) return null;
  return raw as AnimalImportRaw;
};
export async function previewAnimalImport(_previous: ImportActionState, formData: FormData): Promise<ImportActionState> {
  const access = await authorizeFarmPermission("animals.import");
  if (!access.authorized) {
    return { success: false, message: authorizationFailureMessage(access.reason) };
  }
  const submissionId = batchIdSchema.safeParse(formData.get("submissionId"));
  if (!submissionId.success) return { success: false, message: "The upload form expired. Reload this page and choose the file again." };
  const file = formData.get("file");
  if (!(file instanceof File)) return { success: false, message: "Choose an Excel or CSV file." };

  const { farm } = access.context;

  let parsed: Awaited<ReturnType<typeof parseAnimalImportFile>>;
  try {
    parsed = await parseAnimalImportFile(file);
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "The file could not be read. Check it and try again." };
  }

  try {
    const checked = await validateAnimalImportRows(farm.id, parsed.rows);
    const validRows = checked.filter((row) => row.issues.length === 0).length;
    const duplicateRows = checked.filter((row) => row.issues.some((issue) => issue.category === "duplicate")).length;
    const invalidRows = checked.filter((row) => row.issues.length > 0 && !row.issues.some((issue) => issue.category === "duplicate")).length;
    const failedRows = checked.length - validRows;

    await prisma.$transaction(async (transaction) => {
      await transaction.importBatch.create({
        data: {
          id: submissionId.data,
          ...importUploadAttribution(access.context),
          fileType: parsed.fileType,
          originalFilename: parsed.name,
          status: ImportStatus.READY,
          totalRows: checked.length,
          validRows,
          invalidRows: failedRows,
        },
      });
      for (let offset = 0; offset < checked.length; offset += 500) {
        const rows = checked.slice(offset, offset + 500);
        await transaction.importRow.createMany({
          data: rows.map((row) => ({
            batchId: submissionId.data,
            rowNumber: row.rowNumber,
            rawData: row.raw as unknown as Prisma.InputJsonValue,
            validationErrors: issueData(row.issues),
            status: row.issues.length ? ImportRowStatus.INVALID : ImportRowStatus.VALID,
          })),
        });
      }
    });

    revalidatePath("/animals/imports");
    return {
      success: true,
      message: "Preview is ready. Review every row before confirming the import.",
      batchId: submissionId.data,
      totalRows: checked.length,
      validRows,
      invalidRows,
      duplicateRows,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false, message: "This upload was already submitted. Open Import history to review it." };
    }
    return { success: false, message: "The preview could not be saved. Check the database connection and try again." };
  }
}

export async function confirmAnimalImport(batchId: string, _previous: ConfirmImportState, formData: FormData): Promise<ConfirmImportState> {
  const access = await authorizeFarmPermission("animals.import");
  if (!access.authorized) {
    return { success: false, message: authorizationFailureMessage(access.reason) };
  }
  if (!batchIdSchema.safeParse(batchId).success) return { success: false, message: "This import preview is invalid." };
  if (formData.get("confirmation") !== "yes") return { success: false, message: "Confirm that you reviewed the preview before importing." };

  const { farm } = access.context;

  let committedSummary: { importedRows: number; skippedRows: number } | undefined;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const batch = await transaction.importBatch.findFirst({
        where: { ...importBatchFarmScope(access.context, batchId), status: ImportStatus.READY },
        include: { rows: { orderBy: { rowNumber: "asc" } } },
      });
      if (!batch) return { kind: "unavailable" as const };
      const claimed = await transaction.importBatch.updateMany({
        where: { ...importBatchFarmScope(access.context, batchId), status: ImportStatus.READY },
        data: { status: ImportStatus.IMPORTING, startedAt: new Date(), ...importConfirmationAttribution(access.context) },
      });
      if (claimed.count !== 1) return { kind: "unavailable" as const };

      const rows = batch.rows.flatMap((row) => {
        const raw = jsonRaw(row.rawData);
        return raw ? [{ id: row.id, rowNumber: row.rowNumber, raw }] : [];
      });
      if (rows.length !== batch.rows.length) {
        throw new Error("The saved import preview contains invalid row data. No animals were imported.");
      }
      await lockBreedCatalogue(transaction, farm.id);
      const checked = await validateAnimalImportRows(farm.id, rows, transaction);
      const valid = checked.filter((row) => row.issues.length === 0 && row.input);
      const rejected = checked.filter((row) => row.issues.length > 0 || !row.input);
      if (!valid.length) {
        await transaction.importBatch.update({
          where: { id: batch.id, farmId: farm.id },
          data: { status: ImportStatus.READY, validRows: 0, invalidRows: checked.length, startedAt: null },
        });
        for (let offset = 0; offset < rejected.length; offset += 300) {
          const chunk = rejected.slice(offset, offset + 300);
          await transaction.$executeRaw(Prisma.sql`
            UPDATE "import_rows" AS target
            SET "status" = 'INVALID', "validationErrors" = source.errors::jsonb
            FROM (VALUES ${Prisma.join(chunk.map((row) => Prisma.sql`(${rows.find((item) => item.rowNumber === row.rowNumber)!.id}::uuid, ${JSON.stringify(row.issues.length ? row.issues : [{ category: "invalid", message: "This row could not be revalidated." }])})`))}) AS source(id, errors)
            WHERE target."id" = source.id
          `);
        }
      return { kind: "no-valid-rows" as const };
      }

      const ids = new Map<string, string>();
      const parentCodes = [...new Set(valid.flatMap(({ input }) => [input!.damAnimalCode, input!.sireAnimalCode].filter((code): code is string => Boolean(code))))];
      const existingParents = parentCodes.length ? await transaction.animal.findMany({
        where: { farmId: farm.id, animalCode: { in: parentCodes } },
        select: { id: true, animalCode: true },
      }) : [];
      for (const parent of existingParents) ids.set(animalCodeKey(parent.animalCode), parent.id);

      const animalRecords = valid.map(({ input }) => {
        const animal = input!;
        const id = randomUUID();
        ids.set(animalCodeKey(animal.animalCode), id);
        return {
          id,
          farmId: farm.id,
          animalCode: animal.animalCode,
          name: animal.name || null,
          sex: animal.sex,
          breedId: animal.breedId,
          dateOfBirth: animal.dateOfBirth ? new Date(`${animal.dateOfBirth}T00:00:00.000Z`) : null,
          dateAcquired: animal.dateAcquired ? new Date(`${animal.dateAcquired}T00:00:00.000Z`) : null,
          source: animal.source,
          status: animal.status,
          color: animal.color || null,
          notes: animal.notes || null,
        };
      });
      for (let offset = 0; offset < animalRecords.length; offset += 300) {
        await transaction.animal.createMany({ data: animalRecords.slice(offset, offset + 300) });
      }

      const identifiers = valid.flatMap(({ input }) => input!.identifierType && input!.identifierValue
        ? [{ farmId: farm.id, animalId: ids.get(animalCodeKey(input!.animalCode))!, identifierType: input!.identifierType, value: input!.identifierValue, isPrimary: true }]
        : []);
      for (let offset = 0; offset < identifiers.length; offset += 500) {
        await transaction.animalIdentifier.createMany({ data: identifiers.slice(offset, offset + 500) });
      }

      const relationships = valid.flatMap(({ input }) => {
        const offspringId = ids.get(animalCodeKey(input!.animalCode))!;
        const result = [];
        if (input!.damAnimalCode) result.push({ farmId: farm.id, offspringId, parentId: ids.get(animalCodeKey(input!.damAnimalCode))!, relationshipType: "DAM" as const });
        if (input!.sireAnimalCode) result.push({ farmId: farm.id, offspringId, parentId: ids.get(animalCodeKey(input!.sireAnimalCode))!, relationshipType: "SIRE" as const });
        return result;
      });
      for (let offset = 0; offset < relationships.length; offset += 500) {
        await transaction.animalRelationship.createMany({ data: relationships.slice(offset, offset + 500) });
      }

      const nonActive = animalRecords.filter((animal) => animal.status !== "ACTIVE");
      for (let offset = 0; offset < nonActive.length; offset += 500) {
        await transaction.animalStatusHistory.createMany({
          data: nonActive.slice(offset, offset + 500).map((animal) => ({
            farmId: farm.id,
            animalId: animal.id,
            actorUserId: access.context.user.id,
            previousStatus: null,
            newStatus: animal.status,
            reason: "Initial status from bulk registration",
          })),
        });
      }

      const rowIdByNumber = new Map(batch.rows.map((row) => [row.rowNumber, row.id]));
      const importLinks = valid.map(({ rowNumber, input }) => ({ rowId: rowIdByNumber.get(rowNumber)!, animalId: ids.get(animalCodeKey(input!.animalCode))! }));
      for (let offset = 0; offset < importLinks.length; offset += 300) {
        const chunk = importLinks.slice(offset, offset + 300);
        await transaction.$executeRaw(Prisma.sql`
          UPDATE "import_rows" AS target
          SET "status" = 'IMPORTED', "animalId" = source.animal_id::uuid
          FROM (VALUES ${Prisma.join(chunk.map((link) => Prisma.sql`(${link.rowId}::uuid, ${link.animalId}::uuid)`))}) AS source(row_id, animal_id)
          WHERE target."id" = source.row_id
        `);
      }
      for (let offset = 0; offset < rejected.length; offset += 300) {
        const chunk = rejected.slice(offset, offset + 300);
        await transaction.$executeRaw(Prisma.sql`
          UPDATE "import_rows" AS target
          SET "status" = 'INVALID', "validationErrors" = source.errors::jsonb
          FROM (VALUES ${Prisma.join(chunk.map((row) => Prisma.sql`(${batch.rows.find((item) => item.rowNumber === row.rowNumber)!.id}::uuid, ${JSON.stringify(row.issues.length ? row.issues : [{ category: "invalid", message: "This row could not be revalidated." }])})`))}) AS source(id, errors)
          WHERE target."id" = source.id
        `);
      }

      await transaction.importBatch.update({
        where: { id: batch.id, farmId: farm.id },
        data: {
          status: ImportStatus.COMPLETED,
          totalRows: checked.length,
          validRows: valid.length,
          invalidRows: rejected.length,
          importedRows: valid.length,
          completedAt: new Date(),
          confirmedAt: new Date(),
          ...importConfirmationAttribution(access.context),
        },
      });
      return { kind: "completed" as const, importedRows: valid.length, skippedRows: rejected.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 });

    if (result.kind === "unavailable") return { success: false, message: "This preview is unavailable or has already been processed. Open Import history to check its status." };
    if (result.kind === "no-valid-rows") {
      revalidatePath("/animals/imports");
      revalidatePath(`/animals/imports/${batchId}`);
      return { success: false, message: "No valid rows remain. Review the updated row errors and upload a corrected file." };
    }
    committedSummary = { importedRows: result.importedRows, skippedRows: result.skippedRows };
    revalidatePath("/animals");
    revalidatePath("/animals/imports");
    revalidatePath(`/animals/imports/${batchId}`);
    return {
      success: true,
      importedRows: result.importedRows,
      skippedRows: result.skippedRows,
      message: `Imported ${result.importedRows} animal${result.importedRows === 1 ? "" : "s"}. ${result.skippedRows} row${result.skippedRows === 1 ? " was" : "s were"} skipped because of validation errors.`,
    };
  } catch (error) {
    if (committedSummary) {
      return {
        success: true,
        ...committedSummary,
        message: "The animals were saved, but the pages could not be refreshed. Open import history to verify the result.",
      };
    }
    let batchSnapshot: { status: ImportStatus; importedRows: number; invalidRows: number } | null;
    try {
      batchSnapshot = await prisma.importBatch.findFirst({
        where: importBatchFarmScope(access.context, batchId),
        select: { status: true, importedRows: true, invalidRows: true },
      });
    } catch {
      return confirmationFailureResult("unavailable");
    }

    if (batchSnapshot?.status === ImportStatus.READY) {
      try {
        await prisma.$transaction(async (transaction) => {
          const failed = await transaction.importBatch.updateMany({
            where: { ...importBatchFarmScope(access.context, batchId), status: ImportStatus.READY },
            data: { status: ImportStatus.FAILED, startedAt: null, completedAt: new Date(), ...importConfirmationAttribution(access.context) },
          });
          if (failed.count) {
            await transaction.importRow.updateMany({
              where: { batchId, batch: { farmId: farm.id }, status: { in: [ImportRowStatus.PENDING, ImportRowStatus.VALID, ImportRowStatus.INVALID] } },
              data: { status: ImportRowStatus.SKIPPED },
            });
          }
        });
        batchSnapshot = await prisma.importBatch.findFirst({
          where: importBatchFarmScope(access.context, batchId),
          select: { status: true, importedRows: true, invalidRows: true },
        });
      } catch {
        try {
          batchSnapshot = await prisma.importBatch.findFirst({
            where: importBatchFarmScope(access.context, batchId),
            select: { status: true, importedRows: true, invalidRows: true },
          });
        } catch {
          return confirmationFailureResult("unavailable");
        }
      }
    }
    try {
      revalidatePath("/animals/imports");
      revalidatePath(`/animals/imports/${batchId}`);
    } catch {
      // Keep the action response useful even if cache invalidation is unavailable.
    }
    if (isActiveIdentifierUniqueViolation(error)) return confirmationFailureResult(batchSnapshot);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return confirmationFailureResult(batchSnapshot);
    return confirmationFailureResult(batchSnapshot);
  }
}
