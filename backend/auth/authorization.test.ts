import assert from "node:assert/strict";
import type { FarmRole } from "@prisma/client";
import {
  FARM_ROLE_PERMISSIONS,
  animalFarmScope,
  canManageMembershipRole,
  hasFarmPermission,
  importBatchFarmScope,
  importConfirmationAttribution,
  importUploadAttribution,
  resolveFarmAuthorization,
} from "@/backend/auth/authorization-policy";

const farmContext = { status: "ready" as const, farm: { id: "farm-a", name: "JTUEI FARM" } };
const member = {
  userId: "user-a",
  farmId: "farm-a",
  role: "OPERATOR" as FarmRole,
  isActive: true,
  user: { id: "user-a", fullName: "Farm User", email: "user@example.test", isActive: true },
  farm: { id: "farm-a", name: "JTUEI FARM", isActive: true },
};

export function runAuthorizationTests() {
  assert.equal(resolveFarmAuthorization(null, farmContext, member).status, "anonymous", "anonymous users have no farm context");
  assert.equal(resolveFarmAuthorization("user-a", farmContext, { ...member, user: { ...member.user, isActive: false } }).status, "inactive-user");
  assert.equal(resolveFarmAuthorization("user-a", farmContext, { ...member, isActive: false }).status, "membership-inactive");
  assert.equal(resolveFarmAuthorization("user-a", farmContext, { ...member, farm: { ...member.farm, isActive: false } }).status, "farm-inactive");
  assert.equal(resolveFarmAuthorization("user-a", farmContext, null).status, "membership-required");
  assert.equal(resolveFarmAuthorization("user-a", { status: "missing" }, null).status, "farm-missing");
  assert.equal(resolveFarmAuthorization("user-a", { status: "multiple" }, null).status, "farm-multiple");
  assert.equal(resolveFarmAuthorization("different-user", farmContext, member).status, "membership-required", "revoked or mismatched memberships do not authorize");
  assert.equal(resolveFarmAuthorization("user-a", farmContext, { ...member, user: { ...member.user, id: "user-b" } }).status, "membership-required");

  const expectedPermissions: Record<FarmRole, string[]> = {
    OWNER: ["dashboard.read", "farm.records.read", "operational.records.create", "operational.records.edit", "operational.records.delete", "operational.records.correct", "health.read", "health.records.create", "health.records.correct", "health.records.delete", "health.reminders.manage", "health.reminders.legacy.initialize", "memberships.manageOperators", "farm.configure", "farm.breeds.manage", "animals.read", "animals.register", "animals.edit", "animals.lifecycle.manage", "animals.import", "imports.read", "breeding.read", "breeding.records.create", "breeding.records.correct", "breeding.records.delete", "breeding.externalSires.manage"],
    OPERATOR: ["dashboard.read", "farm.records.read", "operational.records.create", "animals.read", "health.read", "health.records.create", "health.reminders.manage", "breeding.read", "breeding.records.create"],
  };
  for (const role of Object.keys(expectedPermissions) as FarmRole[]) {
    assert.deepEqual([...FARM_ROLE_PERMISSIONS[role]].sort(), [...expectedPermissions[role]].sort(), `${role} permissions`);
    assert.equal(hasFarmPermission(role, "animals.import"), role === "OWNER", `${role} animal import permission`);
  }
  const breedingPermissionExpectations = {
    "breeding.read": { OWNER: true, OPERATOR: true },
    "breeding.records.create": { OWNER: true, OPERATOR: true },
    "breeding.records.correct": { OWNER: true, OPERATOR: false },
    "breeding.records.delete": { OWNER: true, OPERATOR: false },
    "breeding.externalSires.manage": { OWNER: true, OPERATOR: false },
  } as const;
  for (const [permission, roles] of Object.entries(breedingPermissionExpectations)) {
    assert.equal(hasFarmPermission("OWNER", permission as keyof typeof breedingPermissionExpectations), roles.OWNER, `OWNER ${permission}`);
    assert.equal(hasFarmPermission("OPERATOR", permission as keyof typeof breedingPermissionExpectations), roles.OPERATOR, `OPERATOR ${permission}`);
  }
  assert.equal(hasFarmPermission("OWNER", "operational.records.create"), true);
  assert.equal(hasFarmPermission("OPERATOR", "operational.records.create"), true, "operators can create operational records");
  assert.equal(hasFarmPermission("OWNER", "operational.records.edit"), true);
  assert.equal(hasFarmPermission("OPERATOR", "operational.records.edit"), false, "operators cannot edit submitted operational records");
  assert.equal(hasFarmPermission("OWNER", "operational.records.correct"), true, "owners can correct submitted operational records");
  assert.equal(hasFarmPermission("OPERATOR", "operational.records.correct"), false);
  assert.equal(hasFarmPermission("OWNER", "operational.records.delete"), true, "owners can delete farm records");
  assert.equal(hasFarmPermission("OPERATOR", "operational.records.delete"), false, "operators cannot delete farm records");
  assert.equal(hasFarmPermission("OWNER", "health.read"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.read"), true, "operators can read farm health records");
  assert.equal(hasFarmPermission("OWNER", "health.records.create"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.records.create"), true, "operators can record operational health data");
  assert.equal(hasFarmPermission("OWNER", "health.records.correct"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.records.correct"), false, "operators cannot correct submitted health records");
  assert.equal(hasFarmPermission("OWNER", "health.records.delete"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.records.delete"), false, "operators cannot delete health records");
  assert.equal(hasFarmPermission("OWNER", "health.reminders.manage"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.reminders.manage"), true, "operators can manage operational preventive-care reminders");
  assert.equal(hasFarmPermission("OWNER", "health.reminders.legacy.initialize"), true);
  assert.equal(hasFarmPermission("OPERATOR", "health.reminders.legacy.initialize"), false, "legacy due dates require owner review before reminder initialization");
  assert.equal(hasFarmPermission("OWNER", "animals.register"), true);
  assert.equal(hasFarmPermission("OPERATOR", "animals.register"), false, "operators cannot register cows");
  assert.equal(hasFarmPermission("OWNER", "animals.edit"), true);
  assert.equal(hasFarmPermission("OPERATOR", "animals.edit"), false, "operators cannot edit cow profiles or identifiers");
  assert.equal(hasFarmPermission("OWNER", "animals.lifecycle.manage"), true, "only owners can manage animal lifecycle events");
  assert.equal(hasFarmPermission("OPERATOR", "animals.lifecycle.manage"), false, "operators cannot change animal lifecycle status");
  assert.equal(hasFarmPermission("OWNER", "memberships.manageOperators"), true);
  assert.equal(hasFarmPermission("OPERATOR", "memberships.manageOperators"), false);
  assert.equal(hasFarmPermission("OWNER", "farm.configure"), true);
  assert.equal(hasFarmPermission("OPERATOR", "farm.configure"), false);
  assert.equal(hasFarmPermission("OWNER", "imports.read"), true, "owners retain import history and management access");
  assert.equal(hasFarmPermission("OPERATOR", "imports.read"), false, "operators cannot read animal import history");
  assert.equal(canManageMembershipRole("OWNER", "OPERATOR"), true);
  assert.equal(canManageMembershipRole("OPERATOR", "OPERATOR"), false, "operators cannot change or grant roles, including their own");
  assert.equal(canManageMembershipRole("OWNER", "OWNER"), false, "owner account management cannot change owner roles");

  const authorization = resolveFarmAuthorization("user-a", farmContext, member);
  assert.equal(authorization.status, "ready");
  if (authorization.status !== "ready") throw new Error("Expected test farm membership to authorize");

  const forgedClientFields = { userId: "attacker", farmId: "farm-b", role: "OWNER" };
  const animalWhere = animalFarmScope(authorization.context, "animal-from-farm-b");
  const batchWhere = importBatchFarmScope(authorization.context, "batch-from-farm-b");
  assert.deepEqual(animalWhere, { farmId: "farm-a", id: "animal-from-farm-b" }, "animal reads bind browser IDs to the server farm");
  assert.deepEqual(batchWhere, { farmId: "farm-a", id: "batch-from-farm-b" }, "import reads bind browser IDs to the server farm");
  assert.notEqual(animalWhere.farmId, forgedClientFields.farmId);
  assert.notEqual(batchWhere.farmId, forgedClientFields.farmId);
  assert.equal(authorization.context.role, "OPERATOR", "the permission role comes from the database membership, never a client value");
  assert.notEqual(authorization.context.user.id, forgedClientFields.userId);

  assert.deepEqual(importUploadAttribution(authorization.context), { farmId: "farm-a", uploadedByUserId: "user-a" });
  assert.deepEqual(importConfirmationAttribution(authorization.context), { confirmedByUserId: "user-a" });
  assert.notEqual(importUploadAttribution(authorization.context).uploadedByUserId, forgedClientFields.userId);
  assert.notEqual(importConfirmationAttribution(authorization.context).confirmedByUserId, forgedClientFields.userId);
}
