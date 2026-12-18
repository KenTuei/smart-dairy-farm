export async function provisionOwner(prisma, input) {
  await prisma.$transaction(async (transaction) => {
    // Transaction-scoped lock serializes all runs for this farm across app instances/processes.
    await transaction.$queryRaw`
      WITH owner_provisioning_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(hashtextextended(${input.farmId}, 0))
      )
      SELECT 1::integer AS acquired FROM owner_provisioning_lock
    `;
    await transaction.$queryRaw`SELECT "id" FROM "farms" WHERE "id" = ${input.farmId}::uuid FOR UPDATE`;

    const farm = await transaction.farm.findUnique({
      where: { id: input.farmId },
      select: { id: true, name: true, isActive: true },
    });
    if (!farm || farm.name !== "JTUEI FARM" || !farm.isActive) {
      throw new Error("The configured farm must be the active JTUEI FARM record.");
    }
    const activeFarmCount = await transaction.farm.count({ where: { isActive: true } });
    if (activeFarmCount !== 1) throw new Error("JTUEI FARM must be the sole active farm before owner provisioning.");

    const existingUser = await transaction.user.findFirst({
      where: { email: { equals: input.email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existingUser) throw new Error("An account with the configured owner email already exists.");

    const existingOwner = await transaction.userFarmMembership.findFirst({
      where: { farmId: input.farmId, role: "OWNER", isActive: true },
      select: { id: true },
    });
    if (existingOwner) throw new Error("JTUEI FARM already has an active owner membership.");

    const user = await transaction.user.create({
      data: { fullName: input.fullName, email: input.email, passwordHash: input.passwordHash },
      select: { id: true },
    });
    await transaction.userFarmMembership.create({
      data: { userId: user.id, farmId: input.farmId, role: "OWNER" },
    });
  });
}
