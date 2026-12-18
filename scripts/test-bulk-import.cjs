/* eslint-disable @typescript-eslint/no-require-imports -- This test-only runner hooks TypeScript source loading for Node's built-in runtime. */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

require("./test-bulk-import-integration.cjs").runGuardUnitTests();

const projectRoot = path.resolve(__dirname, "..");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "server-only") return path.join(projectRoot, "node_modules/server-only/empty.js");
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
Module._extensions[".ts"] = function (module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};

require("../backend/animals/bulk-import.test.ts").runBulkImportTests().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
