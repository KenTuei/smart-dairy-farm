import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FarmRole } from "@prisma/client";
import { hasFarmPermission, resolveFarmAuthorization } from "@/backend/auth/authorization-policy";

const migrationPath = join(
  process.cwd(),
  "backend/prisma/migrations/20261218140000_reduce_farm_roles_to_owner_operator/migration.sql",
);

export function runRoleMigrationTests() {
  const migration = readFileSync(migrationPath, "utf8");

  for (const role of ["OWNER", "ADMIN", "MANAGER", "VETERINARIAN", "WORKER", "VIEWER"]) {
    assert.match(migration, new RegExp(`WHEN '${role}' THEN`), `${role} has an explicit mapping`);
  }

  assert.match(migration, /WHEN 'OWNER' THEN 'OWNER'::"FarmRole"/);
  for (const role of ["ADMIN", "MANAGER", "VETERINARIAN", "WORKER", "VIEWER"]) {
    assert.match(migration, new RegExp(`WHEN '${role}' THEN 'OPERATOR'::"FarmRole"`));
  }

  assert.match(migration, /WHERE "role"::text IN \('VETERINARIAN', 'WORKER', 'VIEWER'\)/,
    "roles without safe general operational write parity are deactivated");
  assert.match(migration, /'previousRole', membership\."role"::text/);
  assert.match(migration, /'previousIsActive', membership\."isActive"/);
  assert.match(migration, /'newIsActive', CASE[\s\S]*?THEN false[\s\S]*?ELSE membership\."isActive"/);
  assert.doesNotMatch(migration, /DELETE\s+FROM\s+"(?:users|user_farm_memberships)"/i,
    "the migration preserves users and membership rows");

  const farmContext = { status: "ready" as const, farm: { id: "farm-a", name: "JTUEI FARM" } };
  const formerViewer = {
    userId: "viewer-a",
    farmId: "farm-a",
    role: "OPERATOR" as FarmRole,
    isActive: false,
    user: { id: "viewer-a", fullName: "Former Viewer", email: "viewer@example.test", isActive: true },
    farm: { id: "farm-a", name: "JTUEI FARM", isActive: true },
  };
  assert.equal(hasFarmPermission(formerViewer.role, "operational.records.create"), true,
    "the test confirms why an active OPERATOR mapping would grant write access");
  assert.equal(resolveFarmAuthorization("viewer-a", farmContext, formerViewer).status, "membership-inactive",
    "a former VIEWER remains unable to use OPERATOR write permissions until owner review");
}
