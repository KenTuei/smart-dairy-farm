import "server-only";
import { prisma } from "@/backend/db/prisma";

export type FarmContext =
  | { status: "ready"; farm: { id: string; name: string } }
  | { status: "missing" }
  | { status: "multiple" };

export async function getFarmContext(): Promise<FarmContext> {
  const farms = await prisma.farm.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
    take: 2,
  });

  if (farms.length === 0) return { status: "missing" };
  if (farms.length > 1) return { status: "multiple" };
  return { status: "ready", farm: farms[0] };
}
