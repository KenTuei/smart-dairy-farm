import "server-only";
import { getFarmAuthorization } from "@/backend/auth/authorization";

export async function getAuthenticatedUser() {
  const authorization = await getFarmAuthorization();
  return authorization.status === "ready" ? authorization.context : null;
}
