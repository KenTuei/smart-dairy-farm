/* eslint-disable @typescript-eslint/no-require-imports -- This runner loads TypeScript tests with Node's built-in runtime. */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const projectRoot = path.resolve(__dirname, "..");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "server-only") return path.join(projectRoot, "node_modules/server-only/empty.js");
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
Module._extensions[".ts"] = function (module, filename) {
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

require("../backend/animals/breed-management.test.ts").runBreedManagementTests().then(async () => {
  const bootstrapTests = await import("../backend/animals/breed-bootstrap.test.mjs");
  await bootstrapTests.runBreedBootstrapTests();
  console.log("Breed catalogue management, farm initialization and registration tests passed.");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
