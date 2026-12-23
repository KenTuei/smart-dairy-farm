/* eslint-disable @typescript-eslint/no-require-imports -- The local runner loads this isolated TypeScript test with Node. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma doubles intentionally implement only list-query behavior. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import path from "node:path";

const ModuleLoader = require("node:module") as typeof import("node:module") & {
  _load: (...args: any[]) => any;
  _resolveFilename: (...args: any[]) => string;
  _extensions: Record<string, (module: any, filename: string) => void>;
};
const farmId = "11111111-1111-4111-8111-111111111111";
const otherFarmId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const testCursorSecret = "isolated-animal-list-cursor-test-secret-32-bytes";
process.env.NEXTAUTH_SECRET = testCursorSecret;
const statuses = ["ACTIVE", "SOLD", "DECEASED", "TRANSFERRED", "MISSING", "CULLED"] as const;
const state: { animals: any[]; breeds: any[]; calls: any[]; role: "OWNER" | "OPERATOR" | "DENIED" } = { animals: [], breeds: [], calls: [], role: "OWNER" };

function uuid(value: number) {
  return `50000000-0000-4000-8000-${value.toString(16).padStart(12, "0")}`;
}

function matches(item: any, where: any): boolean {
  if (!where) return true;
  if (where.farmId && item.farmId !== where.farmId) return false;
  if (where.status && item.status !== where.status) return false;
  if (where.AND && !where.AND.every((condition: any) => matches(item, condition))) return false;
  if (where.OR && !where.OR.some((condition: any) => matches(item, condition))) return false;
  if (where.createdAt) {
    if (where.createdAt.lt && item.createdAt >= where.createdAt.lt) return false;
    if (where.createdAt.gt && item.createdAt <= where.createdAt.gt) return false;
  }
  if (where.id && typeof where.id === "object") {
    if (where.id.lt && item.id >= where.id.lt) return false;
    if (where.id.gt && item.id <= where.id.gt) return false;
  }
  if (where.animalCode?.contains && !item.animalCode.toLocaleLowerCase("en").includes(where.animalCode.contains.toLocaleLowerCase("en"))) return false;
  if (where.animalCode?.gt && item.animalCode <= where.animalCode.gt) return false;
  if (where.animalCode?.lt && item.animalCode >= where.animalCode.lt) return false;
  if (typeof where.animalCode === "string" && item.animalCode !== where.animalCode) return false;
  if (where.name?.contains && !(item.name ?? "").toLocaleLowerCase("en").includes(where.name.contains.toLocaleLowerCase("en"))) return false;
  if (where.identifiers?.some) {
    const identifierWhere = where.identifiers.some;
    if (!item.identifiers.some((identifier: any) => identifier.farmId === identifierWhere.farmId && identifier.validTo === null && identifier.value.toLocaleLowerCase("en").includes(identifierWhere.value.contains.toLocaleLowerCase("en")))) return false;
  }
  return true;
}

const prisma = {
  animal: {
    findMany: async (args: any) => {
      state.calls.push(["animal.findMany", args]);
      const orderBy = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy];
      return state.animals.filter((item) => matches(item, args.where)).sort((left, right) => {
        for (const order of orderBy) {
          const [field, direction] = Object.entries(order)[0] as [string, "asc" | "desc"];
          const comparison = field === "createdAt" ? left.createdAt.getTime() - right.createdAt.getTime() : String(left[field]).localeCompare(String(right[field]));
          if (comparison) return direction === "asc" ? comparison : -comparison;
        }
        return 0;
      }).slice(0, args.take);
    },
  },
  breed: { findMany: async ({ where }: any) => state.breeds.filter((breed: any) => breed.farmId === where.farmId) },
};

const projectRoot = path.resolve(__dirname, "../..");
const originalResolve = ModuleLoader._resolveFilename;
ModuleLoader._resolveFilename = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request === "server-only") return path.join(projectRoot, "node_modules/server-only/empty.js");
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
ModuleLoader._extensions[".ts"] = function (module: NodeModule, filename: string) {
  const ts = require("typescript");
  const output = ts.transpileModule(require("node:fs").readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  (module as NodeModule & { _compile: (source: string, fileName: string) => void })._compile(output, filename);
};

const originalLoad = ModuleLoader._load;
ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request === "@/backend/db/prisma") return { prisma };
  if (request === "@/backend/auth/authorization") return {
    authorizeFarmPermission: async () => state.role === "DENIED" ? { authorized: false, reason: "permission-denied" } : {
      authorized: true,
      context: { farm: { id: farmId, name: "JTUEI FARM" }, user: { id: "user-id", fullName: "Test", email: "test@example.test" }, role: state.role },
    },
    animalFarmScope: (context: any, id?: string) => ({ farmId: context.farm.id, ...(id ? { id } : {}) }),
    hasFarmPermission: (role: string, permission: string) => role === "OWNER" && (permission === "animals.register" || permission === "animals.import"),
  };
  if (request === "server-only") return {};
  return originalLoad.call(this, request, parent, isMain, options);
};

const queries = require("./queries.ts");
ModuleLoader._load = originalLoad;

const params = (values: Record<string, string> = {}) => Promise.resolve(values);
const cursorContext = "smart-dairy-farm:animal-list-cursor:v1:";

function cursorPayload(cursor: string) {
  const [version, payload] = cursor.split(".");
  assert.equal(version, "v1");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

function signedCursor(payloadValue: unknown) {
  const payload = Buffer.from(JSON.stringify(payloadValue)).toString("base64url");
  const signature = createHmac("sha256", testCursorSecret).update(`${cursorContext}${payload}`).digest("base64url");
  return `v1.${payload}.${signature}`;
}

function unsignedMutation(cursor: string, update: Record<string, unknown>) {
  const [, , signature] = cursor.split(".");
  const changedPayload = Buffer.from(JSON.stringify({ ...cursorPayload(cursor), ...update })).toString("base64url");
  return `v1.${changedPayload}.${signature}`;
}

export async function runAnimalListTests() {
  const synthetic = Array.from({ length: 260 }, (_, index) => ({
    id: uuid(index + 1), farmId, animalCode: `COW-${String(Math.floor(index / 2)).padStart(3, "0")}`,
    name: index === 3 ? "Search Daisy" : null, sex: index % 2 ? "FEMALE" : "MALE", dateOfBirth: null,
    status: statuses[index % statuses.length], breedId: null,
    createdAt: new Date(Date.UTC(2025, 0, 1) + Math.floor(index / 3) * 60_000),
    identifiers: [{ farmId, validTo: null, value: index === 4 ? "RFID-SEARCH-4" : `TAG-${index}` }],
  }));
  const foreign = Array.from({ length: 8 }, (_, index) => ({ ...synthetic[index], id: uuid(index + 900), farmId: otherFarmId }));
  state.animals = [...synthetic, ...foreign];
  state.calls = [];
  state.role = "OWNER";

  const first = await queries.getAnimalsPageData(params({ status: "ALL" }));
  assert.equal(first.status, "ready");
  if (first.status !== "ready") return;
  assert.equal(first.pageSize, 25, "server page size is bounded");
  assert.equal(first.animals.length, 25);
  assert.equal(first.hasPreviousPage, false);
  assert.equal(first.hasNextPage, true);
  assert.match(first.nextCursor!, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u, "cursor contains a versioned payload and SHA-256 HMAC");
  assert.deepEqual(state.calls[0][1].orderBy, [{ animalCode: "asc" }, { id: "asc" }], "sort includes a unique deterministic tie-breaker");

  const listed = [...first.animals];
  let cursor = first.nextCursor;
  while (cursor) {
    const page = await queries.getAnimalsPageData(params({ status: "ALL", after: cursor }));
    assert.equal(page.status, "ready");
    if (page.status !== "ready") break;
    assert.equal(page.hasPreviousPage, true);
    listed.push(...page.animals);
    cursor = page.nextCursor;
  }
  assert.equal(listed.length, synthetic.length, "all synthetic farm animals are returned across pages");
  assert.equal(new Set(listed.map((item: any) => item.id)).size, synthetic.length, "pages contain no duplicates");
  assert.deepEqual(listed.map((item: any) => item.id), [...synthetic].sort((left, right) => left.animalCode.localeCompare(right.animalCode) || left.id.localeCompare(right.id)).map((item) => item.id), "no animals are skipped and equal animal codes remain stable");

  const firstNext = await queries.getAnimalsPageData(params({ status: "ALL", after: first.nextCursor! }));
  assert.equal(firstNext.status, "ready");
  if (firstNext.status === "ready") {
    assert.equal(firstNext.hasPreviousPage, true);
    assert.ok(firstNext.previousCursor);
    const previous = await queries.getAnimalsPageData(params({ status: "ALL", before: firstNext.previousCursor! }));
    assert.equal(previous.status, "ready");
    if (previous.status === "ready") assert.deepEqual(previous.animals.map((item: any) => item.id), first.animals.map((item: any) => item.id), "Previous returns the exact prior page");
  }

  const signedPrevious = await queries.getAnimalsPageData(params({ status: "ALL", before: firstNext.status === "ready" ? firstNext.previousCursor! : "" }));
  assert.equal(signedPrevious.status, "ready", "signed Previous cursor remains valid");
  if (signedPrevious.status === "ready") assert.deepEqual(signedPrevious.animals.map((item: any) => item.id), first.animals.map((item: any) => item.id));

  const validCursor = first.nextCursor!;
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: validCursor }))).status, "ready", "valid signed Next cursor works");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: unsignedMutation(validCursor, { animalCode: "COW-999" }) }))).status, "invalid-cursor", "modified animal code is rejected");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: unsignedMutation(validCursor, { id: uuid(9999) }) }))).status, "invalid-cursor", "modified animal ID is rejected");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: unsignedMutation(validCursor, { farmId: otherFarmId }) }))).status, "invalid-cursor", "modified farm binding is rejected");
  assert.equal((await queries.getAnimalsPageData(params({ status: "SOLD", after: unsignedMutation(validCursor, { status: "SOLD" }) }))).status, "invalid-cursor", "modified status binding is rejected");
  const badSignature = validCursor.replace(/.$/u, validCursor.endsWith("A") ? "B" : "A");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: badSignature }))).status, "invalid-cursor", "incorrect HMAC signature is rejected");
  assert.equal((await queries.getAnimalsPageData(params({ q: "Search Daisy", status: "ALL", after: validCursor }))).status, "invalid-cursor", "search binding is enforced");
  assert.equal((await queries.getAnimalsPageData(params({ status: "SOLD", after: validCursor }))).status, "invalid-cursor", "status binding is enforced");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: signedCursor({ ...cursorPayload(validCursor), farmId: otherFarmId }) }))).status, "invalid-cursor", "a correctly signed cursor for another farm is rejected by server context");
  assert.equal((await queries.getAnimalsPageData(params({ status: "ALL", after: signedCursor({ ...cursorPayload(validCursor), q: "Search Daisy" }) }))).status, "invalid-cursor", "signed cursor payload cannot be replayed for another search");

  for (const status of statuses) {
    const matching = synthetic.filter((item) => item.status === status);
    const pages: any[] = [];
    let after: string | null = null;
    do {
      const result: any = await queries.getAnimalsPageData(params({ status, ...(after ? { after } : {}) }));
      assert.equal(result.status, "ready", `${status} filter is accepted`);
      if (result.status !== "ready") break;
      assert.ok(result.animals.every((animal: any) => animal.status === status), `${status} is filtered before pagination`);
      pages.push(...result.animals);
      after = result.nextCursor;
    } while (after);
    assert.deepEqual(pages.map((item: any) => item.id), [...matching].sort((left, right) => left.animalCode.localeCompare(right.animalCode) || left.id.localeCompare(right.id)).map((item) => item.id));
  }

  const activeFirst = await queries.getAnimalsPageData(params({ status: "ACTIVE" }));
  assert.equal(activeFirst.status, "ready");
  if (activeFirst.status === "ready" && activeFirst.nextCursor) {
    const continued = await queries.getAnimalsPageData(params({ status: "ACTIVE", after: activeFirst.nextCursor }));
    assert.equal(continued.status, "ready");
    if (continued.status === "ready") assert.ok(continued.animals.every((animal: any) => animal.status === "ACTIVE"), "cursor continues within the active filter");
    assert.equal((await queries.getAnimalsPageData(params({ status: "SOLD", after: activeFirst.nextCursor }))).status, "invalid-cursor", "changing filters cannot reuse an old filter cursor");
  } else assert.fail("synthetic active list should span more than one page");

  assert.equal((await queries.getAnimalsPageData(params({ after: "not-a-cursor" }))).status, "invalid-cursor");
  assert.equal((await queries.getAnimalsPageData(params({ after: "abc", before: "def" }))).status, "invalid-cursor");
  const incompleteCursor = Buffer.from(JSON.stringify({ id: uuid(1), q: "", status: "ALL", farmId })).toString("base64url");
  assert.equal((await queries.getAnimalsPageData(params({ after: incompleteCursor }))).status, "invalid-cursor", "cursor data from an older shape is rejected");
  const malformedId = Buffer.from(JSON.stringify({ id: "not-a-uuid", animalCode: "COW-001", q: "", status: "ALL", farmId })).toString("base64url");
  assert.equal((await queries.getAnimalsPageData(params({ after: malformedId }))).status, "invalid-cursor");
  const foreignFarmCursor = Buffer.from(JSON.stringify({ id: uuid(1), animalCode: "COW-001", q: "", status: "ALL", farmId: otherFarmId })).toString("base64url");
  assert.equal((await queries.getAnimalsPageData(params({ after: foreignFarmCursor }))).status, "invalid-cursor", "a cursor from another farm cannot be reused");
  assert.equal((await queries.getAnimalsPageData(params({ status: "UNKNOWN" }))).status, "invalid-filter");
  const changedFilterFirstPage = await queries.getAnimalsPageData(params({ status: "SOLD" }));
  assert.equal(changedFilterFirstPage.status, "ready", "changing filter without a cursor restarts at page one");
  if (changedFilterFirstPage.status === "ready") assert.equal(changedFilterFirstPage.animals.length, 25);

  const byName = await queries.getAnimalsPageData(params({ q: "Search Daisy" }));
  assert.equal(byName.status, "ready");
  if (byName.status === "ready") assert.equal(byName.animals.length, 1, "existing name search remains available");
  const byIdentifier = await queries.getAnimalsPageData(params({ q: "RFID-SEARCH-4" }));
  assert.equal(byIdentifier.status, "ready");
  if (byIdentifier.status === "ready") assert.equal(byIdentifier.animals.length, 1, "active identifier search remains available");

  state.role = "OPERATOR";
  const operator = await queries.getAnimalsPageData(params({ status: "ALL" }));
  assert.equal(operator.status, "ready");
  if (operator.status === "ready") {
    assert.equal(operator.canRegisterAnimals, false);
    assert.equal(operator.canImportAnimals, false);
  }
  state.role = "DENIED";
  const callCount = state.calls.length;
  assert.equal((await queries.getAnimalsPageData(params({}))).status, "forbidden");
  assert.equal(state.calls.length, callCount, "unauthorized list requests do not query animal rows");

  const previousSecret = process.env.NEXTAUTH_SECRET;
  state.role = "OWNER";
  delete process.env.NEXTAUTH_SECRET;
  const callsBeforeMissingSecret = state.calls.length;
  assert.equal((await queries.getAnimalsPageData(params({}))).status, "error", "missing or weak signing configuration fails closed");
  assert.equal(state.calls.length, callsBeforeMissingSecret, "animal query does not execute without cursor signing configuration");
  if (previousSecret !== undefined) process.env.NEXTAUTH_SECRET = previousSecret;
}
