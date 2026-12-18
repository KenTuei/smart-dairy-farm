import "server-only";
import type { AnimalStatus } from "@prisma/client";
import { authorizeFarmPermission, type PermissionFailure } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";

type RecentAnimal = { id: string; animalCode: string; name: string | null; status: AnimalStatus };
type DashboardSummary = {
  farmName: string;
  userName: string;
  totalAnimals: number;
  activeAnimals: number;
  recentAnimals: RecentAnimal[];
};

export type OwnerDashboardData = DashboardSummary & {
  role: "OWNER";
  otherAnimalStatuses: { status: Exclude<AnimalStatus, "ACTIVE">; count: number }[];
};

export type OperatorDashboardData = DashboardSummary & { role: "OPERATOR" };
export type DashboardData = OwnerDashboardData | OperatorDashboardData;
export type DashboardDataResult =
  | { status: "ready"; data: DashboardData }
  | { status: "denied"; reason: PermissionFailure }
  | { status: "unavailable" };

const recentAnimalSelect = {
  id: true,
  animalCode: true,
  name: true,
  status: true,
} as const;

export async function getDashboardData(): Promise<DashboardDataResult> {
  const access = await authorizeFarmPermission("dashboard.read");
  if (!access.authorized) return { status: "denied", reason: access.reason };

  const { farm, user, role } = access.context;
  const farmScope = { farmId: farm.id };

  try {
    const recentAnimalsPromise = prisma.animal.findMany({
      where: farmScope,
      orderBy: { createdAt: "desc" },
      take: 5,
      select: recentAnimalSelect,
    });

    if (role === "OWNER") {
      const [statusCounts, recentAnimals] = await Promise.all([
        prisma.animal.groupBy({
          by: ["status"],
          where: farmScope,
          _count: { _all: true },
        }),
        recentAnimalsPromise,
      ]);

      const totalAnimals = statusCounts.reduce((total, item) => total + item._count._all, 0);
      const activeAnimals = statusCounts.find((item) => item.status === "ACTIVE")?._count._all ?? 0;

      return {
        status: "ready",
        data: {
          role,
          farmName: farm.name,
          userName: user.fullName,
          totalAnimals,
          activeAnimals,
          recentAnimals,
          otherAnimalStatuses: statusCounts
            .filter((item) => item.status !== "ACTIVE" && item._count._all > 0)
            .map((item) => ({ status: item.status as Exclude<AnimalStatus, "ACTIVE">, count: item._count._all })),
        },
      };
    }

    const [totalAnimals, activeAnimals, recentAnimals] = await Promise.all([
      prisma.animal.count({ where: farmScope }),
      prisma.animal.count({ where: { ...farmScope, status: "ACTIVE" } }),
      recentAnimalsPromise,
    ]);

    return {
      status: "ready",
      data: {
        role,
        farmName: farm.name,
        userName: user.fullName,
        totalAnimals,
        activeAnimals,
        recentAnimals,
      },
    };
  } catch {
    return { status: "unavailable" };
  }
}
