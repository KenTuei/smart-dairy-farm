import "server-only";

import { z } from "zod";
import { prisma } from "@/backend/db/prisma";
import { authorizationFailureStatus, authorizeFarmPermission, importBatchFarmScope } from "@/backend/auth/authorization";

export async function getImportHistory() {
  const access = await authorizeFarmPermission("imports.read");
  if (!access.authorized) return { status: authorizationFailureStatus(access.reason) };
  try {
    const { farm } = access.context;
    const batches = await prisma.importBatch.findMany({
      where: importBatchFarmScope(access.context),
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        originalFilename: true,
        fileType: true,
        status: true,
        totalRows: true,
        validRows: true,
        invalidRows: true,
        importedRows: true,
        createdAt: true,
        completedAt: true,
      },
    });
    return { status: "ready" as const, farmName: farm.name, batches };
  } catch {
    return { status: "error" as const };
  }
}

export async function getImportBatch(batchId: string) {
  const access = await authorizeFarmPermission("imports.read");
  if (!access.authorized) {
    return access.reason === "farm-missing" ? { status: "missing" as const }
      : access.reason === "farm-multiple" ? { status: "multiple" as const }
        : access.reason === "unavailable" ? { status: "error" as const }
          : { status: "not-found" as const };
  }
  if (!z.uuid().safeParse(batchId).success) return { status: "not-found" as const };
  try {
    const { farm } = access.context;
    const batch = await prisma.importBatch.findFirst({
      where: importBatchFarmScope(access.context, batchId),
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });
    return batch
      ? { status: "ready" as const, batch, farmName: farm.name }
      : { status: "not-found" as const };
  } catch {
    return { status: "error" as const };
  }
}
