/* eslint-disable @typescript-eslint/no-require-imports -- Test runner transpiles project TypeScript for Node's built-in runtime. */
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const projectRoot = path.resolve(__dirname, "..");
process.env.NODE_ENV = "production";
process.env.NEXTAUTH_URL = "https://farm.test";
process.env.NEXTAUTH_SECRET = "isolated-nextauth-http-test-secret-32-chars";
process.env.AUTH_TRUST_PROXY_IPS = "false";

const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === "server-only") return path.join(projectRoot, "node_modules/server-only/empty.js");
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
Module._extensions[".ts"] = function (module, filename) {
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};
Module._extensions[".tsx"] = Module._extensions[".ts"];

require("../backend/auth/nextauth-http.integration.test.ts").runNextAuthHttpIntegrationTests().then(() => {
  console.log("NextAuth HTTP login, session, cookie, CSRF and revocation tests passed.");
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
