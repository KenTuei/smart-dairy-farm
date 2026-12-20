import "server-only";
import type { Prisma } from "@prisma/client";

/** Serialize catalogue writes and new-animal breed assignment for one farm. */
export async function lockBreedCatalogue(transaction: Prisma.TransactionClient, farmId: string) {
  await transaction.$queryRaw`
    WITH breed_catalogue_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(${`breed-catalogue:${farmId}`}, 0))
    )
    SELECT 1::integer AS acquired FROM breed_catalogue_lock
  `;
}
