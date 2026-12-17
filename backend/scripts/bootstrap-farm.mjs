import { PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
const getArgument = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const name = getArgument("--name")?.trim();
const slug = getArgument("--slug")?.trim().toLowerCase();

if (!name || name.length > 120) {
  console.error("Provide a farm name from 1 to 120 characters with --name.");
  process.exit(1);
}
if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
  console.error("Provide a lowercase URL slug with --slug (letters, numbers, and single hyphens).");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required. Set it in .env or the shell environment.");
  process.exit(1);
}

const prisma = new PrismaClient();

try {
  const existingFarmCount = await prisma.farm.count();
  if (existingFarmCount > 0) {
    console.error(
      `Bootstrap stopped: ${existingFarmCount} farm record(s) already exist. This command only creates the first farm.`,
    );
    process.exitCode = 1;
  } else {
    const farm = await prisma.farm.create({ data: { name, slug } });
    console.log(`Created the initial active farm: ${farm.name} (${farm.id}).`);
  }
} catch {
  console.error("Farm bootstrap failed. Check the database connection and unique slug.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
