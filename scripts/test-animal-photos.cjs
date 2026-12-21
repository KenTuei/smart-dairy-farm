/* eslint-disable @typescript-eslint/no-require-imports -- Node's test runner patches CommonJS module loading. */
/* Safe local tests only: image processing and mocked Cloudinary; no database or real upload. */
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

Promise.all([
  require("../backend/animals/photo-foundation.test.ts").runAnimalPhotoFoundationTests(),
  require("../backend/animals/photo-workflow.test.ts").runAnimalPhotoWorkflowTests(),
]).then(() => {
  console.log("Animal photo validation, storage and mocked workflow tests passed.");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
