const STANDARD_DAIRY_BREEDS = ["Friesian", "Ayrshire", "Jersey", "Guernsey", "Crossbreed"];

async function acquireLock(transaction, key) {
  await transaction.$queryRaw`
    WITH farm_bootstrap_lock AS MATERIALIZED (
      SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))
    )
    SELECT 1::integer AS acquired FROM farm_bootstrap_lock
  `;
}

/** Add any missing standard breeds without changing existing active states. */
export async function ensureStandardBreedsForFarm(transaction, farmId) {
  await acquireLock(transaction, `breed-catalogue:${farmId}`);
  const existing = await transaction.breed.findMany({
    where: { farmId, name: { in: STANDARD_DAIRY_BREEDS, mode: "insensitive" } },
    select: { name: true },
  });
  const existingNames = new Set(existing.map(({ name }) => name.toLocaleLowerCase("en")));
  const missing = STANDARD_DAIRY_BREEDS.filter((name) => !existingNames.has(name.toLocaleLowerCase("en")));
  if (missing.length) {
    await transaction.breed.createMany({ data: missing.map((name) => ({ farmId, name })) });
  }
  return missing.length;
}

/** Create the initial farm and its standard breed catalogue atomically. */
export async function createFirstFarmWithStandardBreeds(prisma, { name, slug }) {
  return prisma.$transaction(async (transaction) => {
    await acquireLock(transaction, "farm-bootstrap:first-farm");
    const existingFarmCount = await transaction.farm.count();
    if (existingFarmCount > 0) return { created: false, existingFarmCount };

    const farm = await transaction.farm.create({ data: { name, slug } });
    await ensureStandardBreedsForFarm(transaction, farm.id);
    return { created: true, farm, existingFarmCount: 0 };
  }, { isolationLevel: "Serializable" });
}
