/* eslint-disable @typescript-eslint/no-require-imports -- Test harness mocks server dependencies before loading the real entry points. */
/* eslint-disable @typescript-eslint/no-explicit-any -- Lightweight Prisma doubles record query shapes for security assertions. */
import assert from "node:assert/strict";
import path from "node:path";
import { authenticateCredentials, isCurrentSession } from "@/backend/auth/auth-logic";
import { resolveFarmAuthorization } from "@/backend/auth/authorization-policy";

const ModuleLoader = require("node:module") as typeof import("node:module") & { _load: (...args: any[]) => any };
const farmId = "11111111-1111-4111-8111-111111111111";
const otherFarmId = "55555555-5555-4555-8555-555555555555";
const ownerId = "22222222-2222-4222-8222-222222222222";
const otherFarmOperatorId = "44444444-4444-4444-8444-444444444444";
const state: { role: string; session: boolean; users: any[]; memberships: any[]; audits: any[]; calls: any[] } = {
  role: "OWNER", session: true, users: [], memberships: [], audits: [], calls: [],
};
let idCounter = 0;
let lockTail: Promise<void> = Promise.resolve();
class MockPrismaError extends Error { code = "P2002"; }

function resetState() {
  state.role = "OWNER";
  state.session = true;
  state.users = [{ id: ownerId, fullName: "Farm Owner", email: "owner@example.test", isActive: true, authVersion: 0 }];
  state.memberships = [{ id: "owner-membership", userId: ownerId, farmId, role: "OWNER", isActive: true, createdAt: new Date("2026-01-01") }];
  state.audits = [];
  state.calls = [];
  idCounter = 0;
  lockTail = Promise.resolve();
}

const userDelegate = {
  findFirst: async ({ where }: any) => {
    const email = where.email.equals.toLowerCase();
    return state.users.find((user) => user.email.toLowerCase() === email) ?? null;
  },
  create: async ({ data }: any) => {
    state.calls.push(["user.create", data]);
    if (state.users.some((user) => user.email.toLowerCase() === data.email.toLowerCase())) throw new MockPrismaError("duplicate");
    const user = { id: `00000000-0000-4000-8000-${String(++idCounter).padStart(12, "0")}`, ...data, isActive: true, authVersion: 0 };
    state.users.push(user);
    return { id: user.id };
  },
  update: async ({ where, data }: any) => {
    state.calls.push(["user.update", { where, data }]);
    const user = state.users.find((item) => item.id === where.id);
    if (!user) throw new Error("missing user");
    const update = { ...data };
    if (data.authVersion?.increment) update.authVersion = user.authVersion + data.authVersion.increment;
    Object.assign(user, update);
    return user;
  },
};

const membershipDelegate = {
  findMany: async ({ where, select }: any) => {
    state.calls.push(["membership.findMany", { where, select }]);
    return state.memberships.filter((membership) => membership.farmId === where.farmId && membership.role === where.role).map((membership) => {
      const user = state.users.find((item) => item.id === membership.userId)!;
      return { id: membership.id, isActive: membership.isActive, createdAt: membership.createdAt, user: { id: user.id, fullName: user.fullName, email: user.email, isActive: user.isActive } };
    });
  },
  findFirst: async ({ where }: any) => {
    state.calls.push(["membership.findFirst", { where }]);
    const membership = state.memberships.find((item) => item.userId === where.userId && item.farmId === where.farmId && item.role === where.role);
    if (!membership) return null;
    const user = state.users.find((item) => item.id === membership.userId);
    if (!user) return null;
    return {
      id: membership.id,
      isActive: membership.isActive,
      user: { ...user, memberships: state.memberships.filter((item) => item.userId === user.id && item.role === "OWNER").slice(0, 1).map((item) => ({ id: item.id })) },
    };
  },
  create: async ({ data }: any) => {
    state.calls.push(["membership.create", data]);
    const membership = { id: `membership-${++idCounter}`, ...data, createdAt: new Date() };
    state.memberships.push(membership);
    return { id: membership.id };
  },
  update: async ({ where, data }: any) => {
    state.calls.push(["membership.update", { where, data }]);
    const membership = state.memberships.find((item) => item.id === where.id);
    Object.assign(membership, data);
    return membership;
  },
};

const prisma = {
  user: userDelegate,
  userFarmMembership: membershipDelegate,
  auditLog: { create: async ({ data }: any) => { state.audits.push(data); return data; } },
  async $transaction(operation: (transaction: any) => unknown) {
    let releaseLock: (() => void) | undefined;
    const transaction = {
      user: userDelegate,
      userFarmMembership: membershipDelegate,
      auditLog: this.auditLog,
      async $queryRaw(strings: TemplateStringsArray) {
        const sql = strings.join("?");
        state.calls.push(["queryRaw", sql]);
        assert.match(sql, /pg_advisory_xact_lock/, "normalized-email creation uses a transaction-scoped lock");
        const previous = lockTail;
        let unlock!: () => void;
        lockTail = new Promise<void>((resolve) => { unlock = resolve; });
        await previous;
        releaseLock = unlock;
        return [{ acquired: 1 }];
      },
    };
    try { return await operation(transaction); } finally { releaseLock?.(); }
  },
};

const mockModules: Record<string, unknown> = {
  "@/backend/db/prisma": { prisma },
  "@/backend/auth/authorization": {
    authorizeFarmPermission: async (permission: string) => {
      state.calls.push(["authorize", permission]);
      if (!state.session) return { authorized: false, reason: "anonymous" };
      if (state.role !== "OWNER" || permission !== "memberships.manageOperators") return { authorized: false, reason: "permission-denied" };
      return { authorized: true, context: { user: { id: ownerId, fullName: "Farm Owner", email: "owner@example.test" }, farm: { id: farmId, name: "JTUEI FARM" }, role: "OWNER" } };
    },
  },
  "@/backend/auth/password": { hashPassword: async (password: string) => `argon2id-hash:${password}` },
  "@prisma/client": { Prisma: { TransactionIsolationLevel: { Serializable: "Serializable" }, PrismaClientKnownRequestError: MockPrismaError } },
  "next/cache": { revalidatePath: (route: string) => state.calls.push(["revalidate", route]) },
  "next/navigation": {
    redirect: (destination: string) => { throw new Error(`redirect:${destination}`); },
    notFound: () => { throw new Error("not-found"); },
  },
};

function loadEntryPoint(relativePath: string) {
  const target = path.resolve(__dirname, "../..", relativePath);
  delete require.cache[target];
  const originalLoad = ModuleLoader._load;
  ModuleLoader._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request in mockModules) return mockModules[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require(target); } finally { ModuleLoader._load = originalLoad; }
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

export async function runOperatorManagementTests() {
  resetState();
  const actions = loadEntryPoint("backend/operators/actions.ts");
  const queries = loadEntryPoint("backend/operators/queries.ts");
  const initial = { success: false, message: "" };

  const created = await actions.createOperator(initial, form({
    fullName: "  Farm Operator ", email: "New.Operator@Example.Test ", password: "secure temporary password", role: "OWNER", farmId: "attacker-farm", userId: "attacker-user",
  }));
  assert.equal(created.success, true, "OWNER can create an operator account");
  const createdUser = state.users.find((user) => user.email === "new.operator@example.test");
  assert.ok(createdUser);
  assert.equal(createdUser.passwordHash, "argon2id-hash:secure temporary password", "only a password hash is persisted");
  assert.equal(createdUser.role, undefined, "the account user row accepts no browser-supplied role");
  const createdMembership = state.memberships.find((membership) => membership.userId === createdUser.id);
  assert.equal(createdMembership.role, "OPERATOR", "new accounts always receive OPERATOR role");
  assert.equal(createdMembership.farmId, farmId, "farm comes from the server authorization context");
  assert.equal(state.audits.at(-1).farmId, farmId);
  assert.equal(state.audits.at(-1).actorUserId, ownerId);
  assert.equal(state.audits.at(-1).entityId, createdUser.id);
  assert.equal(JSON.stringify(state.audits.at(-1)).includes("secure temporary password"), false, "audit entries contain no plaintext password");
  assert.equal(JSON.stringify(state.audits.at(-1)).includes(createdUser.passwordHash), false, "audit entries contain no password hash");

  state.users.push({ id: "case-duplicate", fullName: "Existing", email: "UPPER@Example.Test", isActive: true, authVersion: 0 });
  const duplicate = await actions.createOperator(initial, form({ fullName: "Duplicate", email: "upper@example.test", password: "secure temporary password" }));
  assert.equal(duplicate.success, false, "case-insensitive duplicate email is rejected");
  assert.equal(state.users.filter((user) => user.email.toLowerCase() === "upper@example.test").length, 1);

  const beforeConcurrent = state.users.length;
  const concurrent = await Promise.all([
    actions.createOperator(initial, form({ fullName: "Parallel One", email: "parallel@example.test", password: "secure temporary password" })),
    actions.createOperator(initial, form({ fullName: "Parallel Two", email: "PARALLEL@example.test", password: "secure temporary password" })),
  ]);
  assert.equal(concurrent.filter((result: any) => result.success).length, 1, "concurrent case variants create only one account");
  assert.equal(state.users.length, beforeConcurrent + 1);

  const operator = state.users.find((user) => user.email === "new.operator@example.test");
  const membership = state.memberships.find((item) => item.userId === operator.id);
  const otherFarmMembership = { id: "other-farm-membership", userId: operator.id, farmId: otherFarmId, role: "OPERATOR", isActive: true };
  state.memberships.push(otherFarmMembership);
  const globallyActiveBefore = operator.isActive;
  const deactivate = await actions.setOperatorActiveState(initial, form({ userId: operator.id, active: "false", farmId: "foreign-farm", role: "OWNER" }));
  assert.equal(deactivate.success, true);
  assert.equal(operator.isActive, globallyActiveBefore, "deactivation leaves global User.isActive unchanged");
  assert.equal(operator.isActive, true, "farm deactivation does not disable account login");
  assert.equal(operator.authVersion, 1, "deactivation revokes existing sessions");
  assert.equal(membership.isActive, false);
  assert.equal(otherFarmMembership.isActive, true, "deactivation preserves the other farm membership");
  assert.equal(state.audits.at(-1).action, "OPERATOR_DEACTIVATED");
  assert.equal(state.audits.at(-1).actorUserId, ownerId);
  const oldSession = { userId: operator.id, authVersion: 0, authenticatedAt: Date.now() };
  assert.equal(isCurrentSession(oldSession, { isActive: operator.isActive, authVersion: operator.authVersion }), false, "deactivation makes an existing JWT invalid");
  const loginDependencies = {
    findByEmail: async () => ({ id: operator.id, fullName: operator.fullName, email: operator.email, passwordHash: operator.passwordHash, isActive: operator.isActive, authVersion: operator.authVersion }),
    verifyPassword: async (password: string, hash: string) => hash === `argon2id-hash:${password}`,
    getDummyHash: async () => "dummy-hash",
  };
  const reauthenticated = await authenticateCredentials(operator.email, "secure temporary password", loginDependencies);
  assert.ok(reauthenticated, "a farm-only deactivation does not make the global account unable to log in");
  const jtueiAuthorization = resolveFarmAuthorization(reauthenticated.id, { status: "ready", farm: { id: farmId, name: "JTUEI FARM" } }, {
    userId: operator.id, farmId, role: "OPERATOR", isActive: membership.isActive,
    user: { id: operator.id, fullName: operator.fullName, email: operator.email, isActive: operator.isActive },
    farm: { id: farmId, name: "JTUEI FARM", isActive: true },
  });
  assert.equal(jtueiAuthorization.status, "membership-inactive", "reauthenticated operator cannot access JTUEI FARM after membership deactivation");
  const otherFarmAuthorization = resolveFarmAuthorization(reauthenticated.id, { status: "ready", farm: { id: otherFarmId, name: "Other Farm" } }, {
    userId: operator.id, farmId: otherFarmId, role: "OPERATOR", isActive: otherFarmMembership.isActive,
    user: { id: operator.id, fullName: operator.fullName, email: operator.email, isActive: operator.isActive },
    farm: { id: otherFarmId, name: "Other Farm", isActive: true },
  });
  assert.equal(otherFarmAuthorization.status, "ready", "the other active farm membership remains usable after reauthentication");

  const activate = await actions.setOperatorActiveState(initial, form({ userId: operator.id, active: "true" }));
  assert.equal(activate.success, true);
  assert.equal(operator.isActive, globallyActiveBefore, "activation leaves global User.isActive unchanged");
  assert.equal(operator.authVersion, 2, "activation also invalidates prior sessions");
  assert.equal(membership.isActive, true);

  const oldHash = operator.passwordHash;
  const reset = await actions.resetOperatorPassword(initial, form({ userId: operator.id, password: "a new secure password" }));
  assert.equal(reset.success, true);
  assert.notEqual(operator.passwordHash, oldHash);
  assert.equal(operator.passwordHash, "argon2id-hash:a new secure password");
  assert.equal(operator.authVersion, 3, "password reset revokes existing sessions");
  assert.equal(isCurrentSession({ ...oldSession, authVersion: 2 }, { isActive: operator.isActive, authVersion: operator.authVersion }), false, "password reset invalidates a session issued before the reset");
  assert.equal(state.audits.at(-1).action, "OPERATOR_PASSWORD_RESET");
  assert.equal(JSON.stringify(state.audits.at(-1)).includes(operator.passwordHash), false, "password reset audit omits hash and password");

  operator.isActive = false;
  membership.isActive = false;
  const globalDisabledVersion = operator.authVersion;
  const activateGloballyDisabled = await actions.setOperatorActiveState(initial, form({ userId: operator.id, active: "true" }));
  assert.equal(activateGloballyDisabled.success, true);
  assert.equal(membership.isActive, true, "owner can activate the farm membership independently");
  assert.equal(operator.isActive, false, "membership activation does not reactivate a globally disabled user");
  assert.equal(operator.authVersion, globalDisabledVersion + 1);
  const deniedGlobalLogin = await authenticateCredentials(operator.email, "a new secure password", loginDependencies);
  assert.equal(deniedGlobalLogin, null, "globally inactive users cannot log in with an active farm membership");

  const selfDeactivate = await actions.setOperatorActiveState(initial, form({ userId: ownerId, active: "false" }));
  const selfReset = await actions.resetOperatorPassword(initial, form({ userId: ownerId, password: "a new secure password" }));
  assert.equal(selfDeactivate.success, false, "OWNER cannot deactivate their own account through operator management");
  assert.equal(selfReset.success, false, "OWNER cannot reset their own account through operator management");
  assert.equal(state.users.find((user) => user.id === ownerId)?.isActive, true);

  state.memberships.push({ id: "foreign-membership", userId: otherFarmOperatorId, farmId: "foreign-farm", role: "OPERATOR", isActive: true });
  state.users.push({ id: otherFarmOperatorId, fullName: "Other Farm", email: "other@farm.test", isActive: true, authVersion: 0 });
  const crossFarmStatus = await actions.setOperatorActiveState(initial, form({ userId: otherFarmOperatorId, active: "false" }));
  const crossFarmReset = await actions.resetOperatorPassword(initial, form({ userId: otherFarmOperatorId, password: "a new secure password" }));
  assert.equal(crossFarmStatus.success, false, "operator status cannot be changed for another farm");
  assert.equal(crossFarmReset.success, false, "password cannot be reset for another farm");
  assert.equal(state.users.find((user) => user.id === otherFarmOperatorId)?.isActive, true);
  assert.equal(state.calls.filter(([kind]) => kind === "membership.findFirst").every(([, args]: any[]) => args.where.farmId === farmId), true, "target lookups are farm-scoped");

  const listing = await queries.getOperatorManagementData();
  assert.equal(listing.status, "ready");
  if (listing.status === "ready") {
    assert.equal(listing.operators.some((item: any) => item.email === "other@farm.test"), false, "list excludes other-farm operators");
    assert.equal(listing.operators.some((item: any) => "passwordHash" in item), false, "query returns no password hashes");
    assert.equal(listing.operators.find((item: any) => item.email === operator.email)?.membershipIsActive, true);
    assert.equal(listing.operators.find((item: any) => item.email === operator.email)?.userIsActive, false, "operator status distinguishes a disabled global account from farm membership status");
  }
  const listCall = state.calls.filter(([kind]) => kind === "membership.findMany").at(-1);
  assert.equal(listCall[1].where.farmId, farmId);
  assert.equal("passwordHash" in listCall[1].select.user.select, false);

  state.role = "OPERATOR";
  const operatorCreate = await actions.createOperator(initial, form({ fullName: "Unauthorized", email: "unauthorized@example.test", password: "secure temporary password" }));
  const operatorStatus = await actions.setOperatorActiveState(initial, form({ userId: operator.id, active: "false" }));
  const operatorReset = await actions.resetOperatorPassword(initial, form({ userId: operator.id, password: "a new secure password" }));
  const operatorList = await queries.getOperatorManagementData();
  assert.equal(operatorCreate.success, false, "OPERATOR direct create call is denied");
  assert.equal(operatorStatus.success, false, "OPERATOR direct status call is denied");
  assert.equal(operatorReset.success, false, "OPERATOR direct reset call is denied");
  assert.equal(operatorList.status, "forbidden", "OPERATOR direct list query is denied");
  const operatorsPage = loadEntryPoint("app/operators/page.tsx").default;
  await assert.rejects(() => operatorsPage(), /not-found/, "OPERATOR direct page navigation resolves to not found");

  state.role = "OWNER";
  state.session = false;
  assert.equal((await actions.createOperator(initial, form({ fullName: "Anonymous", email: "anonymous@example.test", password: "secure temporary password" }))).success, false, "anonymous direct create call is denied");
}
