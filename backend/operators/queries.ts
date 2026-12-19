import "server-only";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { prisma } from "@/backend/db/prisma";
import type { OperatorAccount } from "@/backend/operators/operator-types";

export async function getOperatorManagementData() {
  const access = await authorizeFarmPermission("memberships.manageOperators");
  if (!access.authorized) {
    if (access.reason === "anonymous") return { status: "anonymous" as const };
    if (access.reason === "farm-missing") return { status: "missing" as const };
    if (access.reason === "farm-multiple") return { status: "multiple" as const };
    if (access.reason === "unavailable") return { status: "error" as const };
    return { status: "forbidden" as const };
  }

  try {
    const { farm } = access.context;
    const memberships = await prisma.userFarmMembership.findMany({
      where: { farmId: farm.id, role: "OPERATOR" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        isActive: true,
        createdAt: true,
        user: { select: { id: true, fullName: true, email: true, isActive: true } },
      },
    });

    const operators: OperatorAccount[] = memberships.map(({ user, isActive, createdAt }) => ({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      membershipIsActive: isActive,
      userIsActive: user.isActive,
      createdAt,
    }));

    return { status: "ready" as const, farmName: farm.name, operators };
  } catch {
    return { status: "error" as const };
  }
}
