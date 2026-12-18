/* eslint-disable @typescript-eslint/no-require-imports -- This runner loads TypeScript integration tests for Node's built-in runtime. */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const projectRoot = path.resolve(__dirname, "..");
const applicationEnvFiles = [".env", ".env.local", ".env.development", ".env.development.local", ".env.production", ".env.production.local", ".env.test.local"];

function parseEnvFile(contents) {
  const values = {};
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    values[match[1]] = value;
  }
  return values;
}

function readEnvFile(filePath) {
  try { return parseEnvFile(fs.readFileSync(filePath, "utf8")); } catch (error) {
    if (error && error.code === "ENOENT") return {};
    throw new Error("Could not safely read environment configuration files.");
  }
}

function databaseIdentity(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("A configured database URL is invalid; database tests were stopped for safety."); }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("A configured database URL is not PostgreSQL; database tests were stopped for safety.");
  const rawHost = url.hostname.toLowerCase();
  const host = ["localhost", "127.0.0.1", "::1"].includes(rawHost) ? "loopback" : rawHost;
  let database;
  let schema;
  try {
    database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    schema = decodeURIComponent(url.searchParams.get("schema") || "public");
  } catch { throw new Error("A configured database URL is malformed; database tests were stopped for safety."); }
  if (!host || !database || !schema) throw new Error("A configured database URL is incomplete; database tests were stopped for safety.");
  return { host, port: Number(url.port || 5432), database, schema };
}

function sameDatabase(firstUrl, secondUrl) {
  const first = databaseIdentity(firstUrl);
  const second = databaseIdentity(secondUrl);
  return first.host === second.host && first.port === second.port && first.database === second.database && first.schema === second.schema;
}

function validateConfiguration({ testUrl, testFarmId, applicationUrls = [] }) {
  if (!testUrl) throw new Error("Set TEST_DATABASE_URL to a dedicated disposable test database.");
  const testIdentity = databaseIdentity(testUrl);
  if (!testIdentity.database.toLowerCase().includes("test")) throw new Error("The TEST_DATABASE_URL database name must contain 'test'.");
  if (!testFarmId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(testFarmId)) {
    throw new Error("Set TEST_FARM_ID to a valid farm UUID in the dedicated test database.");
  }
  for (const applicationUrl of applicationUrls) {
    if (applicationUrl && sameDatabase(testUrl, applicationUrl)) {
      throw new Error("TEST_DATABASE_URL identifies the same database and schema as an application DATABASE_URL or MAIN_DATABASE_URL; tests were stopped for safety.");
    }
  }
  return testIdentity;
}

function loadConfiguration(env = process.env, root = projectRoot) {
  const testLocalFile = readEnvFile(path.join(root, ".env.test.local"));
  const testFile = readEnvFile(path.join(root, ".env.test"));
  const testUrl = env.TEST_DATABASE_URL || testLocalFile.TEST_DATABASE_URL || testFile.TEST_DATABASE_URL;
  const testFarmId = env.TEST_FARM_ID || testLocalFile.TEST_FARM_ID || testFile.TEST_FARM_ID;
  const applicationUrls = [];
  for (const name of ["DATABASE_URL", "MAIN_DATABASE_URL"]) if (env[name]) applicationUrls.push(env[name]);
  for (const file of applicationEnvFiles) {
    const fileEnv = readEnvFile(path.join(root, file));
    for (const name of ["DATABASE_URL", "MAIN_DATABASE_URL"]) if (fileEnv[name]) applicationUrls.push(fileEnv[name]);
  }
  for (const name of ["DATABASE_URL", "MAIN_DATABASE_URL"]) if (testLocalFile[name]) applicationUrls.push(testLocalFile[name]);
  for (const name of ["DATABASE_URL", "MAIN_DATABASE_URL"]) if (testFile[name]) applicationUrls.push(testFile[name]);
  return { testUrl, testFarmId, applicationUrls };
}

function runGuardUnitTests() {
  const assert = require("node:assert/strict");
  const farmId = "123e4567-e89b-42d3-a456-426614174000";
  const test = "postgresql://test:test@LOCALHOST/farm_test?schema=public";
  const check = (name, callback) => { callback(); console.log(`PASS database guard: ${name}`); };
  check("parses host, default port, database and schema without credentials", () => {
    assert.deepEqual(databaseIdentity(test), { host: "loopback", port: 5432, database: "farm_test", schema: "public" });
  });
  check("matches same database with different credentials and URL scheme", () => {
    assert.equal(sameDatabase(test, "postgres://other:secret@localhost:5432/farm_test?schema=public&sslmode=require"), true);
  });
  check("distinguishes database, port and schema", () => {
    assert.equal(sameDatabase(test, "postgres://x:y@localhost/farm_test2?schema=public"), false);
    assert.equal(sameDatabase(test, "postgres://x:y@localhost:5433/farm_test?schema=public"), false);
    assert.equal(sameDatabase(test, "postgres://x:y@localhost/farm_test?schema=private"), false);
  });
  check("rejects application DATABASE_URL identity", () => {
    assert.throws(() => validateConfiguration({ testUrl: test, testFarmId: farmId, applicationUrls: ["postgres://app:password@localhost:5432/farm_test?schema=public"] }), /same database/);
  });
  check("rejects MAIN_DATABASE_URL identity and does not disclose passwords", () => {
    assert.throws(() => validateConfiguration({ testUrl: test, testFarmId: farmId, applicationUrls: ["postgres://app:unique-secret@localhost/farm_test?schema=public"] }), (error) => {
      assert.match(error.message, /same database/);
      assert.equal(error.message.includes("unique-secret"), false);
      return true;
    });
  });
  check("retains test database name and farm UUID requirements", () => {
    assert.throws(() => validateConfiguration({ testUrl: "postgres://x:y@localhost/farm_prod", testFarmId: farmId }), /contain 'test'/);
    assert.throws(() => validateConfiguration({ testUrl: test, testFarmId: "not-a-uuid" }), /valid farm UUID/);
  });
  check("reads test config without treating its DATABASE_URL as the application database", () => {
    const temp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "bulk-guard-"));
    try {
      fs.writeFileSync(path.join(temp, ".env.test"), `TEST_DATABASE_URL=${test}\nTEST_FARM_ID=${farmId}\nDATABASE_URL=postgres://legacy:secret@localhost/farm_test_legacy\nMAIN_DATABASE_URL=postgres://app:secret@localhost/farm_main\n`);
      const config = loadConfiguration({}, temp);
      assert.equal(config.testUrl, test);
      assert.equal(config.applicationUrls.length, 2);
      assert.equal(config.applicationUrls.every((url) => url.includes("secret")), true);
      assert.doesNotThrow(() => validateConfiguration(config));
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });
}

async function runIntegration() {
  let config;
  try {
    config = loadConfiguration();
    validateConfiguration(config);
  } catch (error) {
    console.error(`Integration tests were not run: ${error.message}`);
    process.exitCode = 2;
    return;
  }

  process.env.TEST_DATABASE_URL = config.testUrl;
  process.env.TEST_FARM_ID = config.testFarmId;
  process.env.DATABASE_URL = config.testUrl;
  const originalResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request === "server-only") return path.join(projectRoot, "node_modules/server-only/empty.js");
    if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
    return originalResolve.call(this, request, parent, isMain, options);
  };
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "next/cache") return { revalidatePath() {} };
    return originalLoad.call(this, request, parent, isMain);
  };
  Module._extensions[".ts"] = function (module, filename) {
    const source = fs.readFileSync(filename, "utf8");
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename }).outputText;
    module._compile(output, filename);
  };
  require("../backend/animals/bulk-import.integration.test.ts").runBulkImportIntegrationTests().catch(async (error) => {
    console.error(error);
    process.exitCode = 1;
    try { await require("../backend/db/prisma.ts").prisma.$disconnect(); } catch {}
  });
}

module.exports = { databaseIdentity, sameDatabase, validateConfiguration, loadConfiguration, runGuardUnitTests };
if (require.main === module) runIntegration();
