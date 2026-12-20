import assert from "node:assert/strict";
import { createFirstFarmWithStandardBreeds, ensureStandardBreedsForFarm } from "../scripts/farm-bootstrap-core.mjs";

const farmId = "farm-bootstrap-test";
const breeds = [];
let farms = [];
let nextId = 0;
const tx = {
  $queryRaw: async () => [{ acquired: 1 }],
  farm: {
    count: async () => farms.length,
    create: async ({ data }) => {
      const farm = { id: farmId, ...data };
      farms.push(farm);
      return farm;
    },
  },
  breed: {
    findMany: async ({ where }) => breeds.filter((breed) => breed.farmId === where.farmId && where.name.in.some((name) => name.toLowerCase() === breed.name.toLowerCase())),
    createMany: async ({ data }) => {
      for (const item of data) breeds.push({ id: `breed-${++nextId}`, isActive: true, ...item });
      return { count: data.length };
    },
  },
};
const prisma = { $transaction: async (callback) => callback(tx) };

export async function runBreedBootstrapTests() {
  farms = [];
  breeds.length = 0;
  nextId = 0;

  const created = await createFirstFarmWithStandardBreeds(prisma, { name: "Test Farm", slug: "test-farm" });
  assert.equal(created.created, true);
  assert.deepEqual(breeds.map((breed) => breed.name), ["Friesian", "Ayrshire", "Jersey", "Guernsey", "Crossbreed"]);
  assert.ok(breeds.every((breed) => breed.farmId === farmId));

  const repeated = await createFirstFarmWithStandardBreeds(prisma, { name: "Ignored", slug: "ignored" });
  assert.equal(repeated.created, false);
  assert.equal(farms.length, 1);
  assert.equal(breeds.length, 5, "repeated first-farm bootstrap does not create duplicate breeds");

  breeds.push({ id: "custom", farmId, name: "Brown Swiss", isActive: true });
  const jersey = breeds.find((breed) => breed.name === "Jersey");
  jersey.isActive = false;
  const createdMissing = await ensureStandardBreedsForFarm(tx, farmId);
  assert.equal(createdMissing, 0, "existing farm initialization does not duplicate existing standard names");
  assert.equal(jersey.isActive, false, "existing inactive standard breeds remain inactive");
  assert.ok(breeds.some((breed) => breed.name === "Brown Swiss" && breed.isActive), "custom breeds are unchanged");
}
