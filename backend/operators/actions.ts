"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFarmPermission } from "@/backend/auth/authorization";
import { hashPassword } from "@/backend/auth/password";
import { prisma } from "@/backend/db/prisma";
import type { OperatorActionState } from "@/backend/operators/operator-types";

const operatorSchema = z.object({
  fullName: z.string().trim().min(2, "Enter a name with at least 2 characters.").max(160, "Name must be 160 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(254, "Email must be 254 characters or fewer.").transform((value) => value.toLowerCase()),
  password: z.string().min(12, "Password must be at least 12 characters.").max(128, "Password must be 128 characters or fewer."),
});

const passwordSchema = z.string().min(12, "Password must be at least 12 characters.").max(128, "Password must be 128 characters or fewer.");
const userIdSchema = z.uuid();
const failed = (message: string, fieldErrors?: Record<string, string[]>): OperatorActionState => ({ success: false, message, fieldErrors });
const authorized = () => authorizeFarmPermission("memberships.manageOperators");
const value = (formData: FormData, key: string) => {
  const field = formData.get(key);
  return typeof field === "string" ? field : "";
};

function isUniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createOperator(_previous: OperatorActionState, formData: FormData): Promise<OperatorActionState> {
  const access = await authorized();
  if (!access.authorized) return failed("You are not authorized to manage operator accounts.");

  const parsed = operatorSchema.safeParse({
    fullName: value(formData, "fullName"),
    email: value(formData, "email"),
    password: value(formData, "password"),
  });
  if (!parsed.success) return failed("Check the highlighted fields and try again.", parsed.error.flatten().fieldErrors);

  const { farm, user: actor } = access.context;
  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const result = await prisma.$transaction(async (transaction) => {
      // Serialize same normalized email attempts across application instances.
      await transaction.$queryRaw`
        WITH operator_email_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtextextended(${parsed.data.email}, 0))
        )
        SELECT 1::integer AS acquired FROM operator_email_lock
      `;

      const existingUser = await transaction.user.findFirst({
        where: { email: { equals: parsed.data.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (existingUser) return { kind: "duplicate" as const };

      const operator = await transaction.user.create({
        data: {
          fullName: parsed.data.fullName,
          email: parsed.data.email,
          passwordHash,
        },
        select: { id: true },
      });
      const membership = await transaction.userFarmMembership.create({
        data: { userId: operator.id, farmId: farm.id, role: "OPERATOR", isActive: true },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "OPERATOR_CREATED",
          entityType: "User",
          entityId: operator.id,
          details: { membershipId: membership.id, role: "OPERATOR" },
        },
      });
      return { kind: "created" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "duplicate") {
      return failed("An account with that email already exists.", { email: ["Use a different email address."] });
    }

    revalidatePath("/operators");
    return { success: true, message: "Operator account created successfully." };
  } catch (error) {
    if (isUniqueConflict(error)) return failed("An account with that email already exists.", { email: ["Use a different email address."] });
    return failed("The operator account could not be created. Check the database connection and try again.");
  }
}

export async function setOperatorActiveState(_previous: OperatorActionState, formData: FormData): Promise<OperatorActionState> {
  const access = await authorized();
  if (!access.authorized) return failed("You are not authorized to manage operator accounts.");

  const parsedId = userIdSchema.safeParse(value(formData, "userId"));
  const desiredState = value(formData, "active");
  if (!parsedId.success || (desiredState !== "true" && desiredState !== "false")) {
    return failed("The operator account request is invalid.");
  }
  if (parsedId.data === access.context.user.id) return failed("You cannot change your own OWNER account here.");

  const isActive = desiredState === "true";
  const { farm, user: actor } = access.context;
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const membership = await transaction.userFarmMembership.findFirst({
        where: { userId: parsedId.data, farmId: farm.id, role: "OPERATOR" },
        select: {
          id: true,
          isActive: true,
          user: {
            select: {
              id: true,
              memberships: { where: { role: "OWNER" }, select: { id: true }, take: 1 },
            },
          },
        },
      });
      if (!membership || membership.user.memberships.length) return { kind: "not-found" as const };

      if (membership.isActive === isActive) {
        return { kind: "unchanged" as const };
      }

      await transaction.user.update({
        where: { id: membership.user.id },
        data: { authVersion: { increment: 1 } },
      });
      await transaction.userFarmMembership.update({
        where: { id: membership.id },
        data: { isActive },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: isActive ? "OPERATOR_ACTIVATED" : "OPERATOR_DEACTIVATED",
          entityType: "User",
          entityId: membership.user.id,
          details: { membershipId: membership.id, isActive },
        },
      });
      return { kind: "updated" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failed("That operator account could not be found for this farm.");
    revalidatePath("/operators");
    return { success: true, message: result.kind === "unchanged" ? "The operator account already has that status." : `Operator ${isActive ? "activated" : "deactivated"} successfully.` };
  } catch {
    return failed("The operator status could not be updated. Check the database connection and try again.");
  }
}

export async function resetOperatorPassword(_previous: OperatorActionState, formData: FormData): Promise<OperatorActionState> {
  const access = await authorized();
  if (!access.authorized) return failed("You are not authorized to manage operator accounts.");

  const parsedId = userIdSchema.safeParse(value(formData, "userId"));
  const parsedPassword = passwordSchema.safeParse(value(formData, "password"));
  if (!parsedId.success || !parsedPassword.success) {
    return failed("Check the password and account selection, then try again.", parsedPassword.success ? undefined : { password: parsedPassword.error.issues.map((issue) => issue.message) });
  }
  if (parsedId.data === access.context.user.id) return failed("You cannot reset your own OWNER password here.");

  const { farm, user: actor } = access.context;
  try {
    const passwordHash = await hashPassword(parsedPassword.data);
    const result = await prisma.$transaction(async (transaction) => {
      const membership = await transaction.userFarmMembership.findFirst({
        where: { userId: parsedId.data, farmId: farm.id, role: "OPERATOR" },
        select: {
          id: true,
          user: {
            select: {
              id: true,
              memberships: { where: { role: "OWNER" }, select: { id: true }, take: 1 },
            },
          },
        },
      });
      if (!membership || membership.user.memberships.length) return { kind: "not-found" as const };

      await transaction.user.update({
        where: { id: membership.user.id },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      await transaction.auditLog.create({
        data: {
          farmId: farm.id,
          actorUserId: actor.id,
          action: "OPERATOR_PASSWORD_RESET",
          entityType: "User",
          entityId: membership.user.id,
          details: { membershipId: membership.id },
        },
      });
      return { kind: "updated" as const };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "not-found") return failed("That operator account could not be found for this farm.");
    revalidatePath("/operators");
    return { success: true, message: "Operator password reset. Existing sessions have been invalidated." };
  } catch {
    return failed("The operator password could not be reset. Check the database connection and try again.");
  }
}
