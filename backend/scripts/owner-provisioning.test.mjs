import assert from "node:assert/strict";
import { provisionOwner } from "./owner-provisioning.mjs";

export async function runOwnerProvisioningConcurrencyTest() {
  let lockTail = Promise.resolve();
  let nextUserId = 0;
  const users = [];
  const memberships = [];
  const fakePrisma = {
    async $transaction(operation) {
      let unlock;
      const transaction = {
        async $queryRaw(strings) {
          const query = strings.join("?");
          if (query.includes("pg_advisory_xact_lock")) {
            assert.match(query, /WITH owner_provisioning_lock AS MATERIALIZED/);
            assert.match(query, /SELECT 1::integer AS acquired FROM owner_provisioning_lock/);
            assert.doesNotMatch(query, /^\s*SELECT\s+pg_advisory_xact_lock/i, "Prisma must not deserialize a void-valued result column");
            const previous = lockTail;
            lockTail = new Promise((resolve) => { unlock = resolve; });
            await previous;
            return [{ acquired: 1 }];
          }
          return [];
        },
        farm: {
          findUnique: async () => ({ id: "farm-1", name: "JTUEI FARM", isActive: true }),
          count: async () => 1,
        },
        user: {
          findFirst: async ({ where }) => users.find((user) => user.email.toLowerCase() === where.email.equals.toLowerCase()) ?? null,
          create: async ({ data }) => {
            const user = { id: `user-${++nextUserId}`, ...data };
            users.push(user);
            return { id: user.id };
          },
        },
        userFarmMembership: {
          findFirst: async ({ where }) => memberships.find((membership) => membership.farmId === where.farmId && membership.role === where.role && membership.isActive) ?? null,
          create: async ({ data }) => {
            memberships.push({ id: `membership-${memberships.length + 1}`, ...data, isActive: true });
          },
        },
      };
      try {
        return await operation(transaction);
      } finally {
        unlock?.();
      }
    },
  };

  const results = await Promise.allSettled([
    provisionOwner(fakePrisma, { farmId: "farm-1", email: "one@example.test", fullName: "Owner One", passwordHash: "hash-one" }),
    provisionOwner(fakePrisma, { farmId: "farm-1", email: "two@example.test", fullName: "Owner Two", passwordHash: "hash-two" }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, "one concurrent owner provisioning call succeeds");
  assert.equal(memberships.filter((membership) => membership.role === "OWNER" && membership.isActive).length, 1, "the farm has only one active owner after concurrent calls");
}
