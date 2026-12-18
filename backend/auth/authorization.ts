import "server-only";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/backend/auth/options";
import { prisma } from "@/backend/db/prisma";
import { getFarmContext } from "@/backend/farms/farm-context";
import {
  resolveFarmAuthorization,
  hasFarmPermission,
  type FarmPermission,
  type FarmAuthorizationResult,
  type PermissionFailure,
} from "@/backend/auth/authorization-policy";

export {
  authorizationFailureMessage,
  authorizationFailureStatus,
  animalFarmScope,
  importBatchFarmScope,
  importUploadAttribution,
  importConfirmationAttribution,
  canManageMembershipRole,
  hasFarmPermission,
  FARM_ROLE_PERMISSIONS,
} from "@/backend/auth/authorization-policy";
export type {
  FarmPermission,
  FarmAuthorizationContext,
  FarmAuthorizationResult,
  PermissionFailure,
} from "@/backend/auth/authorization-policy";

export async function getFarmAuthorization(): Promise<FarmAuthorizationResult> {
  try {
    const session = await getServerSession(authOptions);
    const sessionUserId = session?.user?.id ?? null;
    if (!sessionUserId) return { status: "anonymous" };

    const farmContext = await getFarmContext();
    if (farmContext.status !== "ready") return resolveFarmAuthorization(sessionUserId, farmContext, null);

    const membership = await prisma.userFarmMembership.findUnique({
      where: { userId_farmId: { userId: sessionUserId, farmId: farmContext.farm.id } },
      select: {
        userId: true,
        farmId: true,
        role: true,
        isActive: true,
        user: { select: { id: true, fullName: true, email: true, isActive: true } },
        farm: { select: { id: true, name: true, isActive: true } },
      },
    });
    return resolveFarmAuthorization(sessionUserId, farmContext, membership);
  } catch {
    return { status: "unavailable" };
  }
}

export type PermissionAuthorization =
  | { authorized: true; context: import("@/backend/auth/authorization-policy").FarmAuthorizationContext }
  | { authorized: false; reason: PermissionFailure };

export async function authorizeFarmPermission(permission: FarmPermission): Promise<PermissionAuthorization> {
  const result = await getFarmAuthorization();
  if (result.status !== "ready") return { authorized: false, reason: result.status };
  if (!hasFarmPermission(result.context.role, permission)) {
    return { authorized: false, reason: "permission-denied" };
  }
  return { authorized: true, context: result.context };
}
