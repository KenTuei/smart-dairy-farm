/* eslint-disable @typescript-eslint/no-require-imports -- The project test runner transpiles TypeScript directly for Node. */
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
  const fs = require("node:fs");
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};
Module._extensions[".tsx"] = Module._extensions[".ts"];

require("../backend/dashboard/dashboard.test.ts").runDashboardTests().then(() => {
  console.log("Dashboard route and role access tests passed.");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
