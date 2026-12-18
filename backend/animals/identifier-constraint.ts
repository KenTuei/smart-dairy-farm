import { Prisma } from "@prisma/client";

export const ACTIVE_IDENTIFIER_INDEX = "animal_identifiers_active_farm_type_value_ci_key";

export function isActiveIdentifierUniqueViolation(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target = error.meta?.target;
  if (typeof target === "string") {
    return target.trim().toLowerCase() === ACTIVE_IDENTIFIER_INDEX.toLowerCase();
  }
  if (!Array.isArray(target)) return false;

  const normalizedTarget = target.map((part) => String(part).replace(/["'`\s]/g, "").toLowerCase()).sort();
  const expectedFields = ["farmid", "identifiertype", "lower(value)"].sort();
  return normalizedTarget.length === expectedFields.length && normalizedTarget.every((part, index) => part === expectedFields[index]);
}
