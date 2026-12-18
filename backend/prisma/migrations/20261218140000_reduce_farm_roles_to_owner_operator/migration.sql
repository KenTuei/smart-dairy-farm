BEGIN;

-- Preserve legacy role and activity details for owner review before narrowing the enum.
-- These audit rows have no actor because this is a database migration, not a user action.
INSERT INTO "audit_logs" ("id", "farmId", "actorUserId", "action", "entityType", "entityId", "details", "createdAt")
SELECT
    gen_random_uuid(),
    membership."farmId",
    NULL,
    'FARM_ROLE_MIGRATION',
    'UserFarmMembership',
    membership."id"::text,
    jsonb_build_object(
        'previousRole', membership."role"::text,
        'newRole', 'OPERATOR',
        'previousIsActive', membership."isActive",
        'newIsActive', CASE
            WHEN membership."role"::text IN ('VETERINARIAN', 'WORKER', 'VIEWER') THEN false
            ELSE membership."isActive"
        END,
        'migration', '20261218140000_reduce_farm_roles_to_owner_operator'
    ),
    CURRENT_TIMESTAMP
FROM "user_farm_memberships" AS membership
WHERE membership."role"::text <> 'OWNER';

-- These roles did not have the same broad operational write access as OPERATOR.
-- Keep their memberships and history, but require explicit owner review/reactivation.
UPDATE "user_farm_memberships"
SET "isActive" = false
WHERE "role"::text IN ('VETERINARIAN', 'WORKER', 'VIEWER');

ALTER TABLE "user_farm_memberships"
ALTER COLUMN "role" DROP DEFAULT;

ALTER TYPE "FarmRole" RENAME TO "FarmRole_previous";
CREATE TYPE "FarmRole" AS ENUM ('OWNER', 'OPERATOR');

ALTER TABLE "user_farm_memberships"
ALTER COLUMN "role" TYPE "FarmRole"
USING (
    CASE "role"::text
        WHEN 'OWNER' THEN 'OWNER'::"FarmRole"
        WHEN 'ADMIN' THEN 'OPERATOR'::"FarmRole"
        WHEN 'MANAGER' THEN 'OPERATOR'::"FarmRole"
        WHEN 'VETERINARIAN' THEN 'OPERATOR'::"FarmRole"
        WHEN 'WORKER' THEN 'OPERATOR'::"FarmRole"
        WHEN 'VIEWER' THEN 'OPERATOR'::"FarmRole"
        ELSE NULL::"FarmRole"
    END
);

DROP TYPE "FarmRole_previous";

ALTER TABLE "user_farm_memberships"
ALTER COLUMN "role" SET DEFAULT 'OPERATOR';

COMMIT;
