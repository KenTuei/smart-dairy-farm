import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { provisionOwner } from "./owner-provisioning.mjs";

const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
const fullName = process.env.OWNER_FULL_NAME?.trim();
const password = process.env.OWNER_PASSWORD;
const farmId = process.env.JTUEI_FARM_ID?.trim();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (
  !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  !fullName || fullName.length > 160 ||
  !password || password.length < 12 || password.length > 128 ||
  !farmId || !uuidPattern.test(farmId) ||
  !process.env.DATABASE_URL
) {
  console.error("Owner provisioning configuration is invalid. Review backend/authentication.md.");
  process.exit(1);
}

const prisma = new PrismaClient();
try {
  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });

  await provisionOwner(prisma, {
    farmId,
    email,
    fullName,
    passwordHash,
  });

  console.log("JTUEI FARM owner account provisioned successfully.");
} catch (error) {
  const expectedMessages = new Set([
    "The configured farm must be the active JTUEI FARM record.",
    "JTUEI FARM must be the sole active farm before owner provisioning.",
    "An account with the configured owner email already exists.",
    "JTUEI FARM already has an active owner membership.",
  ]);
  console.error(error instanceof Error && expectedMessages.has(error.message)
    ? `Owner provisioning stopped: ${error.message}`
    : "Owner provisioning failed. Check database connectivity and configuration.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
