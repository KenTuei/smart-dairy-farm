import type { FarmRole } from "@prisma/client";
import type { FarmContext } from "@/backend/farms/farm-context";

export type FarmPermission =
  | "dashboard.read"
  | "farm.records.read"
  | "operational.records.create"
  | "operational.records.edit"
  | "operational.records.delete"
  | "operational.records.correct"
  | "health.read"
  | "health.records.create"
  | "health.records.correct"
  | "health.records.delete"
  | "health.reminders.manage"
  | "health.reminders.legacy.initialize"
  | "memberships.manageOperators"
  | "farm.configure"
  | "farm.breeds.manage"
  | "animals.read"
  | "animals.register"
  | "animals.edit"
  | "animals.lifecycle.manage"
  | "animals.import"
  | "imports.read"
  | "breeding.read"
  | "breeding.records.create"
  | "breeding.records.correct"
  | "breeding.records.delete"
  | "breeding.externalSires.manage";

export const FARM_ROLE_PERMISSIONS: Record<FarmRole, readonly FarmPermission[]> = {
  OWNER: [
    "dashboard.read", "farm.records.read", "operational.records.create", "operational.records.edit", "operational.records.delete", "operational.records.correct",
    "health.read", "health.records.create", "health.records.correct", "health.records.delete", "health.reminders.manage", "health.reminders.legacy.initialize",
    "memberships.manageOperators", "farm.configure", "farm.breeds.manage", "animals.read", "animals.register",
    "animals.edit", "animals.lifecycle.manage", "animals.import", "imports.read",
    "breeding.read", "breeding.records.create", "breeding.records.correct", "breeding.records.delete", "breeding.externalSires.manage",
  ],
  OPERATOR: [
    "dashboard.read", "farm.records.read", "operational.records.create", "animals.read", "health.read", "health.records.create", "health.reminders.manage",
    "breeding.read", "breeding.records.create",
  ],
};

export type FarmAuthorizationContext = {
  user: { id: string; fullName: string; email: string };
  farm: { id: string; name: string };
  role: FarmRole;
};

export type FarmAuthorizationFailure =
  | "anonymous"
  | "farm-missing"
  | "farm-multiple"
  | "inactive-user"
  | "membership-required"
  | "membership-inactive"
  | "farm-inactive"
  | "unavailable";

export type FarmAuthorizationResult =
  | { status: "ready"; context: FarmAuthorizationContext }
  | { status: FarmAuthorizationFailure };

export type MembershipSnapshot = {
  userId: string;
  farmId: string;
  role: FarmRole;
  isActive: boolean;
  user: { isActive: boolean; id: string; fullName: string; email: string };
  farm: { id: string; name: string; isActive: boolean };
};

export function resolveFarmAuthorization(
  sessionUserId: string | null,
  farmContext: FarmContext,
  membership: MembershipSnapshot | null,
): FarmAuthorizationResult {
  if (!sessionUserId) return { status: "anonymous" };
  if (farmContext.status === "missing") return { status: "farm-missing" };
  if (farmContext.status === "multiple") return { status: "farm-multiple" };
  if (
    !membership ||
    membership.userId !== sessionUserId ||
    membership.user.id !== sessionUserId ||
    membership.farmId !== farmContext.farm.id
  ) {
    return { status: "membership-required" };
  }
  if (!membership.user.isActive) return { status: "inactive-user" };
  if (!membership.isActive) return { status: "membership-inactive" };
  if (!membership.farm.isActive || membership.farm.id !== farmContext.farm.id) {
    return { status: "farm-inactive" };
  }

  return {
    status: "ready",
    context: {
      user: { id: membership.user.id, fullName: membership.user.fullName, email: membership.user.email },
      farm: { id: membership.farm.id, name: membership.farm.name },
      role: membership.role,
    },
  };
}

export function hasFarmPermission(role: FarmRole, permission: FarmPermission): boolean {
  return FARM_ROLE_PERMISSIONS[role].includes(permission);
}

export function canManageMembershipRole(actorRole: FarmRole, targetRole: FarmRole): boolean {
  return actorRole === "OWNER" && targetRole === "OPERATOR";
}

export type PermissionFailure = FarmAuthorizationFailure | "permission-denied";

export function authorizationFailureMessage(reason: PermissionFailure) {
  switch (reason) {
    case "anonymous": return "Your session has expired. Sign in and try again.";
    case "farm-missing": return "No active farm is configured.";
    case "farm-multiple": return "More than one active farm is configured. This system supports one active farm.";
    case "membership-required": return "Your account does not have an active membership in JTUEI FARM.";
    case "membership-inactive": return "Your JTUEI FARM membership is inactive. Contact a farm administrator.";
    case "inactive-user": return "This account is inactive. Contact a farm administrator.";
    case "farm-inactive": return "JTUEI FARM is inactive. Contact a farm administrator.";
    case "permission-denied": return "Your farm role does not allow this action.";
    default: return "Farm access could not be verified. Please try again later.";
  }
}

export function authorizationFailureStatus(reason: PermissionFailure): "missing" | "multiple" | "error" | "forbidden" {
  if (reason === "farm-missing") return "missing";
  if (reason === "farm-multiple") return "multiple";
  if (reason === "unavailable") return "error";
  return "forbidden";
}

export function animalFarmScope(context: FarmAuthorizationContext, animalId?: string) {
  return { farmId: context.farm.id, ...(animalId ? { id: animalId } : {}) };
}

export function importBatchFarmScope(context: FarmAuthorizationContext, batchId?: string) {
  return { farmId: context.farm.id, ...(batchId ? { id: batchId } : {}) };
}

export function importUploadAttribution(context: FarmAuthorizationContext) {
  return { farmId: context.farm.id, uploadedByUserId: context.user.id };
}

export function importConfirmationAttribution(context: FarmAuthorizationContext) {
  return { confirmedByUserId: context.user.id };
}
