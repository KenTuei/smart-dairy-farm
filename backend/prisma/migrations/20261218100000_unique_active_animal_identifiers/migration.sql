-- Prisma cannot model a unique expression index with a partial predicate.
-- Keep the regular Prisma index in schema.prisma for lookups; this SQL index
-- enforces the application's farm/type/case-insensitive/active identifier rule.
CREATE UNIQUE INDEX "animal_identifiers_active_farm_type_value_ci_key"
ON "animal_identifiers" ("farmId", "identifierType", lower("value"))
WHERE "validTo" IS NULL;
