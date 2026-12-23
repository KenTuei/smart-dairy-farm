/* eslint-disable @typescript-eslint/no-require-imports -- Load Prisma only after validating TEST_DATABASE_URL and retain CommonJS test-runner conventions. */
/*
 * Disposable PostgreSQL integration checks for preventive-care reminder constraints.
 * This script refuses to initialize Prisma unless TEST_DATABASE_URL is the exact
 * dedicated database and is distinct from configured application database identities.
 */
const expectedDatabase = "smart_dairy_farm_health_test";

function identity(raw, label) {
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${label} is not a valid PostgreSQL connection URL.`); }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error(`${label} must use PostgreSQL.`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!database) throw new Error(`${label} has no database name.`);
  const port = url.port || "5432";
  const schema = url.searchParams.get("schema") || "public";
  return { host: url.hostname.toLowerCase(), port, database, schema };
}

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error("Set TEST_DATABASE_URL to the disposable preventive-care test database.");
const testIdentity = identity(testUrl, "TEST_DATABASE_URL");
if (testIdentity.database !== expectedDatabase) throw new Error(`Refusing to run: the test database must be named ${expectedDatabase}.`);
for (const name of ["DATABASE_URL", "MAIN_DATABASE_URL"]) {
  if (!process.env[name]) continue;
  const configured = identity(process.env[name], name);
  if (configured.host === testIdentity.host && configured.port === testIdentity.port && configured.database === testIdentity.database && configured.schema === testIdentity.schema) {
    throw new Error(`Refusing to run: TEST_DATABASE_URL identifies the same database and schema as ${name}.`);
  }
}

// Prisma is deliberately loaded only after database identity validation.
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
const tracked = { farmIds: [], userIds: [], membershipIds: [], animalIds: [], careRecordIds: [], planIds: [], reminderIds: [] };
const id = () => require("node:crypto").randomUUID();
const slug = `health-reminder-test-${id()}`;
const codeA = `HR-${id().slice(0, 8)}`;
const codeB = `HR-${id().slice(0, 8)}`;
let cleanupErrors = [];

async function cleanup() {
  const steps = [
    ["reminders", () => prisma.preventiveCareReminder.deleteMany({ where: { id: { in: tracked.reminderIds } } })],
    ["plans", () => prisma.preventiveCarePlan.deleteMany({ where: { id: { in: tracked.planIds } } })],
    ["care records", () => prisma.preventiveCareRecord.deleteMany({ where: { id: { in: tracked.careRecordIds } } })],
    ["animals", () => prisma.animal.deleteMany({ where: { id: { in: tracked.animalIds } } })],
    ["memberships", () => prisma.userFarmMembership.deleteMany({ where: { id: { in: tracked.membershipIds } } })],
    ["users", () => prisma.user.deleteMany({ where: { id: { in: tracked.userIds } } })],
    ["farms", () => prisma.farm.deleteMany({ where: { id: { in: tracked.farmIds } } })],
  ];
  for (const [label, run] of steps) {
    const key = { reminders: "reminderIds", plans: "planIds", "care records": "careRecordIds", animals: "animalIds", memberships: "membershipIds", users: "userIds", farms: "farmIds" }[label];
    if (!tracked[key].length) continue;
    try { await run(); } catch { cleanupErrors.push(label); }
  }
}

async function run() {
  const rows = await prisma.$queryRaw`SELECT current_database() AS database, current_schema() AS schema`;
  if (rows.length !== 1 || rows[0].database !== expectedDatabase || rows[0].schema !== testIdentity.schema) {
    throw new Error("Refusing to write: the connected PostgreSQL database or schema does not match the validated disposable test identity.");
  }
  const farmA = await prisma.farm.create({ data: { name: "Synthetic Health Reminder Test A", slug: `${slug}-a` } }); tracked.farmIds.push(farmA.id);
  const farmB = await prisma.farm.create({ data: { name: "Synthetic Health Reminder Test B", slug: `${slug}-b` } }); tracked.farmIds.push(farmB.id);
  const owner = await prisma.user.create({ data: { fullName: "Synthetic Owner", email: `${id()}@example.invalid`, passwordHash: "integration-test-only-not-a-login-hash" } }); tracked.userIds.push(owner.id);
  const operator = await prisma.user.create({ data: { fullName: "Synthetic Operator", email: `${id()}@example.invalid`, passwordHash: "integration-test-only-not-a-login-hash" } }); tracked.userIds.push(operator.id);
  for (const user of [owner, operator]) { const member = await prisma.userFarmMembership.create({ data: { userId: user.id, farmId: farmA.id, role: user.id === owner.id ? "OWNER" : "OPERATOR" } }); tracked.membershipIds.push(member.id); }
  const animalA = await prisma.animal.create({ data: { farmId: farmA.id, animalCode: codeA, sex: "FEMALE" } }); tracked.animalIds.push(animalA.id);
  const animalB = await prisma.animal.create({ data: { farmId: farmB.id, animalCode: codeB, sex: "FEMALE" } }); tracked.animalIds.push(animalB.id);
  const plan = await prisma.preventiveCarePlan.create({ data: { farmId: farmA.id, animalId: animalA.id, careType: "VACCINATION", description: "Synthetic integration schedule", createdByUserId: owner.id, recurrenceInterval: null, recurrenceUnit: null } }); tracked.planIds.push(plan.id);
  const otherPlan = await prisma.preventiveCarePlan.create({ data: { farmId: farmA.id, animalId: animalA.id, careType: "DEWORMING", description: "Synthetic second schedule", createdByUserId: owner.id, recurrenceInterval: null, recurrenceUnit: null } }); tracked.planIds.push(otherPlan.id);
  const sourceB = await prisma.preventiveCareRecord.create({ data: { farmId: farmB.id, animalId: animalB.id, submittedByUserId: operator.id, careType: "VACCINATION", administeredAt: new Date("2026-01-01T08:00:00Z"), nextDueAt: new Date("2026-06-01T08:00:00Z") } }); tracked.careRecordIds.push(sourceB.id);

  const originalReminder = await prisma.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: plan.id, dueDate: new Date("2026-06-01T00:00:00Z"), createdByUserId: owner.id } }); tracked.reminderIds.push(originalReminder.id);
  const otherPlanReminder = await prisma.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: otherPlan.id, dueDate: new Date("2026-06-01T00:00:00Z"), createdByUserId: owner.id } }); tracked.reminderIds.push(otherPlanReminder.id);
  await prisma.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: plan.id, dueDate: new Date("2026-06-02T00:00:00Z"), status: "SUPERSEDED", supersedesReminderId: otherPlanReminder.id, createdByUserId: owner.id } }).then(() => { throw new Error("Composite farm/animal/plan supersession foreign key accepted a reminder from another plan."); }, (error) => { if (error.code !== "P2003") throw error; });
  await prisma.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: plan.id, dueDate: new Date("2026-06-02T00:00:00Z"), createdByUserId: owner.id } }).then(() => { throw new Error("Partial unique index did not reject a second scheduled reminder."); }, (error) => { if (error.code !== "P2002") throw error; });
  await prisma.preventiveCareReminder.create({ data: { farmId: farmB.id, animalId: animalB.id, planId: plan.id, dueDate: new Date("2026-06-03T00:00:00Z"), createdByUserId: owner.id } }).then(() => { throw new Error("Composite farm/animal/plan foreign key accepted a cross-farm plan."); }, (error) => { if (error.code !== "P2003") throw error; });
  await prisma.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: plan.id, dueDate: new Date("2026-06-04T00:00:00Z"), preventiveCareRecordId: sourceB.id, status: "COMPLETED", completedAt: new Date("2026-06-04T08:00:00Z"), createdByUserId: owner.id } }).then(() => { throw new Error("Composite farm/animal/care-record foreign key accepted a foreign record."); }, (error) => { if (error.code !== "P2003" && error.code !== "P2002") throw error; });

  const rollbackPlan = await prisma.preventiveCarePlan.create({ data: { farmId: farmA.id, animalId: animalA.id, careType: "DEWORMING", description: "Rollback schedule", createdByUserId: owner.id } }); tracked.planIds.push(rollbackPlan.id);
  const countBefore = await prisma.preventiveCareReminder.count({ where: { planId: rollbackPlan.id } });
  try { await prisma.$transaction(async (tx) => { const row = await tx.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: rollbackPlan.id, dueDate: new Date("2026-07-01T00:00:00Z"), createdByUserId: owner.id } }); tracked.reminderIds.push(row.id); throw new Error("rollback marker"); }); } catch (error) { if (!(error instanceof Error) || error.message !== "rollback marker") throw error; }
  if ((await prisma.preventiveCareReminder.count({ where: { planId: rollbackPlan.id } })) !== countBefore) throw new Error("Transaction rollback did not remove the synthetic reminder.");
  // The transaction above rolled back. Keeping the generated ID in the cleanup
  // set is safe: deleteMany can only target that UUID, and it is now absent.

  const concurrentPlan = await prisma.preventiveCarePlan.create({ data: { farmId: farmA.id, animalId: animalA.id, careType: "DEWORMING", description: "Concurrency schedule", createdByUserId: owner.id } }); tracked.planIds.push(concurrentPlan.id);
  const concurrent = await Promise.allSettled([0, 1].map(() => prisma.$transaction((tx) => tx.preventiveCareReminder.create({ data: { farmId: farmA.id, animalId: animalA.id, planId: concurrentPlan.id, dueDate: new Date("2026-08-01T00:00:00Z"), createdByUserId: owner.id } }))));
  for (const result of concurrent) if (result.status === "fulfilled") tracked.reminderIds.push(result.value.id);
  if (concurrent.filter((result) => result.status === "fulfilled").length !== 1) throw new Error("Concurrent scheduled reminder inserts were not uniquely constrained.");
  console.log("Preventive-care reminder PostgreSQL constraints, rollback and uniqueness checks passed.");
}

run().catch((error) => { console.error(error instanceof Error ? error.message : "Integration test failed."); process.exitCode = 1; }).finally(async () => {
  await cleanup();
  await prisma.$disconnect();
  if (cleanupErrors.length) { console.error(`Cleanup incomplete for tracked synthetic ${cleanupErrors.join(", ")}; inspect only the dedicated disposable test database before retrying cleanup.`); process.exitCode = 1; }
});
