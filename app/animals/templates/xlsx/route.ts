import { authorizationFailureMessage, authorizeFarmPermission } from "@/backend/auth/authorization";
import { createXlsxAnimalTemplate } from "@/backend/animals/template-responses";

export async function GET() {
  const access = await authorizeFarmPermission("animals.import");
  if (!access.authorized) {
    const status = access.reason === "anonymous" ? 401 : access.reason === "unavailable" ? 503 : 403;
    return Response.json({ error: authorizationFailureMessage(access.reason) }, { status, headers: { "Cache-Control": "no-store" } });
  }
  return createXlsxAnimalTemplate();
}
