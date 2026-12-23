import "server-only";
import type { AnimalStatus, AnimalSex } from "@prisma/client";
import { authorizeFarmPermission, hasFarmPermission, type PermissionFailure } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import { feedingDateSchema, getNairobiFeedingTime } from "@/backend/feeding/validation";
import { getNairobiProductionDate, toPrismaProductionDate } from "@/backend/milk/validation";

export type FeedingQueryResult<T> =
  | { status: "ready"; data: T }
  | { status: "denied"; reason: PermissionFailure }
  | { status: "invalid-date" }
  | { status: "unavailable" };

export type DailyFeedingData = {
  farmName: string;
  feedingDate: string;
  feedingTime: string;
  canCreate: boolean;
  canManageRecords: boolean;
  animals: { id: string; animalCode: string; name: string | null }[];
  records: {
    id: string;
    feedingTime: string;
    feedName: string;
    quantity: string;
    unit: string;
    notes: string | null;
    animal: { id: string; animalCode: string; name: string | null; sex: AnimalSex; status: AnimalStatus };
    recordedBy: { fullName: string };
  }[];
};

export async function getDailyFeedingData(requestedDate?: string): Promise<FeedingQueryResult<DailyFeedingData>> {
  const access = await authorizeFarmPermission("farm.records.read");
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const feedingDate = requestedDate ?? getNairobiProductionDate();
  const parsedDate = feedingDateSchema.safeParse(feedingDate);
  if (!parsedDate.success) return { status: "invalid-date" };

  try {
    const [animals, records] = await Promise.all([
      prisma.animal.findMany({
        where: { farmId: access.context.farm.id, status: "ACTIVE" },
        select: { id: true, animalCode: true, name: true },
        orderBy: { animalCode: "asc" },
      }),
      prisma.feedingRecord.findMany({
        where: { farmId: access.context.farm.id, feedingDate: toPrismaProductionDate(parsedDate.data), deletedAt: null },
        select: {
          id: true,
          feedingTime: true,
          feedName: true,
          quantity: true,
          unit: true,
          notes: true,
          animal: { select: { id: true, animalCode: true, name: true, sex: true, status: true } },
          recordedBy: { select: { fullName: true } },
        },
        orderBy: [{ feedingTime: "desc" }, { createdAt: "desc" }],
      }),
    ]);

    return {
      status: "ready",
      data: {
        farmName: access.context.farm.name,
        feedingDate: parsedDate.data,
        feedingTime: getNairobiFeedingTime(),
        canCreate: hasFarmPermission(access.context.role, "operational.records.create"),
        canManageRecords: hasFarmPermission(access.context.role, "operational.records.correct")
          && hasFarmPermission(access.context.role, "operational.records.delete"),
        animals,
        records: records.map((record) => ({ ...record, quantity: record.quantity.toString() })),
      },
    };
  } catch (error) {
    console.error(
      "Failed to load daily feeding records.",
      error instanceof Error ? error.message : "Unknown error",
    );
    return { status: "unavailable" };
  }
}
