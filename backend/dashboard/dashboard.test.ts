/* eslint-disable @typescript-eslint/no-require-imports -- This test loads the real route and server query with isolated dependency doubles. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma and Next.js dependency doubles intentionally use loose argument types. */
import assert from "node:assert/strict";
import path from "node:path";

const ModuleLoader = require("node:module") as typeof import("node:module") & {
  _load: (...args: any[]) => any;
  _resolveFilename: (...args: any[]) => any;
  _extensions: Record<string, (module: any, filename: string) => void>;
};
const projectRoot = path.resolve(__dirname, "../..");
const originalResolve = ModuleLoader._resolveFilename;
ModuleLoader._resolveFilename = function (request: string, parent: unknown, isMain: boolean, options: unknown) {
  if (request.startsWith("@/")) request = path.join(projectRoot, request.slice(2));
  return originalResolve.call(this, request, parent, isMain, options);
};
ModuleLoader._extensions[".ts"] = function (module: any, filename: string) {
  const fs = require("node:fs") as typeof import("node:fs");
  const ts = require("typescript") as typeof import("typescript");
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  }).outputText;
  module._compile(output, filename);
};
ModuleLoader._extensions[".tsx"] = ModuleLoader._extensions[".ts"];

const farmId = "11111111-1111-4111-8111-111111111111";
const userId = "55555555-5555-4555-8555-555555555555";
const calls: [string, any][] = [];
let ioCalls = 0;
const state: Record<string, any> = {
  role: "OWNER",
  session: true,
  userActive: true,
  membershipActive: true,
  farmActive: true,
  farmAvailable: true,
  otherFarmStatus: null,
  totalAnimals: 7,
  activeAnimals: 5,
  recentAnimals: [{ id: "animal-1", animalCode: "JF-001", name: "Kijani", status: "ACTIVE" }],
};

const prisma = {
  userFarmMembership: {
    findUnique: async ({ where }: any) => {
      calls.push(["membership.findUnique", { where }]);
      if (state.membershipPresent === false) return null;
      return {
        userId,
        farmId: where.userId_farmId.farmId,
        role: state.role,
        isActive: state.membershipActive,
        user: { id: userId, fullName: "Farm User", email: "farm@example.test", isActive: state.userActive },
        farm: { id: where.userId_farmId.farmId, name: "JTUEI FARM", isActive: state.farmActive },
      };
    },
  },
  animal: {
    count: async (args: any) => {
      calls.push(["animal.count", args]);
      assert.equal(args.where.farmId, farmId, "animal counts are scoped to the authorized farm");
      return args.where.status === "ACTIVE" ? state.activeAnimals : state.totalAnimals;
    },
    groupBy: async (args: any) => {
      calls.push(["animal.groupBy", args]);
      assert.equal(args.where.farmId, farmId, "animal status summaries are scoped to the authorized farm");
      return [
        { status: "ACTIVE", _count: { _all: state.activeAnimals } },
        { status: "SOLD", _count: { _all: 2 } },
        { status: "DECEASED", _count: { _all: 0 } },
      ];
    },
    findMany: async (args: any) => {
      calls.push(["animal.findMany", args]);
      assert.equal(args.where.farmId, farmId, "recent animal links are scoped to the authorized farm");
      return state.recentAnimals;
    },
  },
};

const redirect = (destination: string): never => {
  const error = new Error(`Redirected to ${destination}`) as Error & { destination: string };
  error.destination = destination;
  throw error;
};

const mockModules: Record<string, unknown> = {
  "server-only": {},
  "@/backend/db/prisma": { prisma },
  "@/backend/auth/options": { authOptions: {} },
  "@/backend/farms/farm-context": {
    getFarmContext: async () => state.farmAvailable
      ? state.otherFarmStatus
        ? { status: state.otherFarmStatus }
        : { status: "ready", farm: { id: farmId, name: "JTUEI FARM" } }
      : { status: "missing" },
  },
  "next-auth/next": { getServerSession: async () => state.session ? { user: { id: userId } } : null },
  "next/navigation": { redirect },
  "next/cache": { io: async () => { ioCalls++; } },
  "@/frontend/farm/farm-workspace-layout": { FarmWorkspaceLayout: ({ children }: any) => children },
};

const originalLoad = ModuleLoader._load;
ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request in mockModules) return mockModules[request];
  return originalLoad.call(this, request, parent, isMain);
};

const queryModule = require("./queries.ts") as typeof import("./queries");
const React = require("react") as typeof import("react");
const dashboardView = require("../../frontend/dashboard/dashboard-view.tsx") as typeof import("../../frontend/dashboard/dashboard-view");
const dashboardLoading = require("../../frontend/dashboard/dashboard-loading.tsx") as typeof import("../../frontend/dashboard/dashboard-loading");
const dashboardRoute = require("../../app/dashboard/page.tsx") as { default: () => unknown };
const dashboardContent = require("../../app/dashboard/dashboard-content.tsx") as { default: (...args: unknown[]) => Promise<any> };
const dashboardLayout = require("../../app/dashboard/layout.tsx") as { default: (props: { children: unknown }) => any };

function clearCalls() {
  calls.splice(0, calls.length);
}

function rootDashboardComponent(element: any) {
  assert.equal(element.type, dashboardView.DashboardView, "the route renders the shared role-selecting dashboard view");
  return dashboardView.DashboardView(element.props);
}

function collectHrefs(node: any): string[] {
  if (Array.isArray(node)) return node.flatMap(collectHrefs);
  if (!node || typeof node !== "object") return [];
  const ownHref = typeof node.props?.href === "string" ? [node.props.href] : [];
  return [...ownHref, ...collectHrefs(node.props?.children)];
}

function getSuspendedDashboardContent() {
  const page = dashboardRoute.default() as any;
  assert.equal(page.type, React.Suspense, "the lightweight dashboard page places its server child inside Suspense");
  assert.equal(page.props.children.type, dashboardContent.default, "the async server data loader is the suspended child");
  assert.equal(page.props.fallback.type, dashboardLoading.DashboardLoading, "the fallback is the data-free dashboard skeleton");
  return page.props.children;
}

export async function runDashboardTests() {
  state.role = "OWNER";
  state.session = true;
  state.userActive = true;
  state.membershipActive = true;
  state.farmActive = true;
  state.farmAvailable = true;
  state.otherFarmStatus = null;
  clearCalls();

  const layoutElement = dashboardLayout.default({ children: "dashboard-page" });
  assert.equal(layoutElement.type, React.Suspense, "the dashboard layout suspends its authenticated workspace");
  const workspaceElement = layoutElement.props.children;
  await workspaceElement.type(workspaceElement.props);
  assert.equal(ioCalls, 1, "request-specific NextAuth session validation is deferred inside the layout Suspense boundary");

  const ownerResult = await queryModule.getDashboardData();
  assert.equal(ownerResult.status, "ready");
  if (ownerResult.status !== "ready") throw new Error("Expected OWNER dashboard data");
  assert.equal(ownerResult.data.role, "OWNER");
  assert.equal(ownerResult.data.totalAnimals, 7);
  assert.equal(ownerResult.data.activeAnimals, 5);
  assert.deepEqual(ownerResult.data.otherAnimalStatuses, [{ status: "SOLD", count: 2 }], "only status counts backed by records are returned");
  assert.ok(calls.some(([name]) => name === "animal.groupBy"), "OWNER receives the actual status breakdown");
  assert.equal(calls.find(([name]) => name === "animal.groupBy")?.[1].where.farmId, farmId);

  clearCalls();
  getSuspendedDashboardContent();
  assert.equal(calls.length, 0, "rendering the page shell does not start personalized database reads");
  const fallback = dashboardLoading.DashboardLoading() as any;
  assert.equal(fallback.props["aria-busy"], "true");
  assert.equal(fallback.props.children.props.children[0].props.role, "status");
  const ownerElement = await dashboardContent.default();
  const ownerComponent = rootDashboardComponent(ownerElement);
  assert.equal(ownerComponent.type, dashboardView.OwnerDashboard, "OWNER is routed to the OWNER dashboard component");
  const ownerDashboard = dashboardView.OwnerDashboard(ownerComponent.props);
  const ownerHrefs = collectHrefs(ownerDashboard);
  assert.ok(ownerHrefs.includes("/operators"), "OWNER dashboard links to existing operator management");
  assert.ok(ownerHrefs.includes("/milk"), "OWNER dashboard links to existing milk production");
  assert.ok(ownerHrefs.includes("/health"), "OWNER dashboard links to the existing health landing page");
  assert.ok(ownerHrefs.includes("/animals"), "OWNER dashboard links to animal profiles for the first breeding workflow");

  state.role = "OPERATOR";
  clearCalls();
  const operatorResult = await queryModule.getDashboardData();
  assert.equal(operatorResult.status, "ready");
  if (operatorResult.status !== "ready") throw new Error("Expected OPERATOR dashboard data");
  assert.equal(operatorResult.data.role, "OPERATOR");
  assert.equal(operatorResult.data.totalAnimals, 7);
  assert.equal(operatorResult.data.activeAnimals, 5);
  assert.equal("otherAnimalStatuses" in operatorResult.data, false, "OWNER-only status breakdown is not returned to OPERATOR");
  assert.equal(calls.some(([name]) => name === "animal.groupBy"), false, "OPERATOR does not query OWNER-only status breakdown data");
  assert.ok(calls.filter(([name]) => name === "animal.count").every(([, args]) => args.where.farmId === farmId));

  clearCalls();
  getSuspendedDashboardContent();
  assert.equal(calls.length, 0, "OPERATOR dashboard data is deferred until its suspended server child renders");
  const operatorElement = await dashboardContent.default();
  const operatorComponent = rootDashboardComponent(operatorElement);
  assert.equal(operatorComponent.type, dashboardView.OperatorDashboard, "OPERATOR is routed to the OPERATOR dashboard component");
  const operatorDashboard = dashboardView.OperatorDashboard(operatorComponent.props);
  const operatorHrefs = collectHrefs(operatorDashboard);
  assert.ok(operatorHrefs.includes("/milk"), "OPERATOR dashboard links to existing milk production");
  assert.ok(operatorHrefs.includes("/health"), "OPERATOR dashboard links to the existing health landing page");
  assert.equal(operatorHrefs.includes("/operators"), false, "OPERATOR dashboard does not link to operator account management");

  clearCalls();
  const forgedElement = await dashboardContent.default({ role: "OWNER", farmId: "forged-farm", userId: "forged-user" });
  assert.equal(rootDashboardComponent(forgedElement).type, dashboardView.OperatorDashboard, "forged route values cannot change the server-derived role");
  assert.ok(calls.every(([, args]) => JSON.stringify(args).indexOf("forged-farm") === -1), "forged farm IDs are not used in dashboard queries");

  state.session = false;
  await assert.rejects(() => dashboardContent.default(), (error: any) => error.destination === "/login", "anonymous dashboard visits redirect to login from the protected server child");

  state.session = true;
  state.userActive = false;
  assert.equal((await queryModule.getDashboardData()).status, "denied", "inactive users cannot obtain dashboard data");
  state.userActive = true;
  state.membershipActive = false;
  assert.equal((await queryModule.getDashboardData()).status, "denied", "inactive memberships cannot obtain dashboard data");
  state.membershipActive = true;
  state.farmActive = false;
  assert.equal((await queryModule.getDashboardData()).status, "denied", "inactive farms cannot provide dashboard data");
  state.farmActive = true;
  state.farmAvailable = false;
  assert.equal((await queryModule.getDashboardData()).status, "denied", "missing farm configuration fails closed");
  state.farmAvailable = true;
  state.otherFarmStatus = "multiple";
  assert.equal((await queryModule.getDashboardData()).status, "denied", "multiple active farm configuration fails closed");
}
