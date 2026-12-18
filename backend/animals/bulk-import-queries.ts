import "server-only";

import { z } from "zod";
import { getFarmContext } from "@/backend/farms/farm-context";
import { prisma } from "@/backend/db/prisma";

export async function getImportHistory() {
  try {
    const farm = await getFarmContext();
    if (farm.status !== "ready") return { status: farm.status as "missing" | "multiple" };
    const batches = await prisma.importBatch.findMany({
      where: { farmId: farm.farm.id },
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
    return { status: "ready" as const, farmName: farm.farm.name, batches };
  } catch {
    return { status: "error" as const };
  }
}

export async function getImportBatch(batchId: string) {
  if (!z.uuid().safeParse(batchId).success) return { status: "not-found" as const };
  try {
    const farm = await getFarmContext();
    if (farm.status !== "ready") return { status: farm.status as "missing" | "multiple" };
    const batch = await prisma.importBatch.findFirst({
      where: { id: batchId, farmId: farm.farm.id },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });
    return batch
      ? { status: "ready" as const, batch, farmName: farm.farm.name }
      : { status: "not-found" as const };
  } catch {
    return { status: "error" as const };
  }
}
