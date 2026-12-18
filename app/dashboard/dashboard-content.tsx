import { redirect } from "next/navigation";
import { io } from "next/cache";
import { authorizationFailureMessage } from "@/backend/auth/authorization";
import { getDashboardData } from "@/backend/dashboard/queries";
import { DashboardUnavailable, DashboardView } from "@/frontend/dashboard/dashboard-view";

export default async function DashboardContent() {
  // Session validation may invoke NextAuth's synchronous crypto internals.
  // Keep it and all personalized database reads behind the page Suspense boundary.
  await io();
  const result = await getDashboardData();

  if (result.status === "denied" && result.reason === "anonymous") {
    redirect("/login");
  }

  if (result.status === "denied") {
    return <DashboardUnavailable message={authorizationFailureMessage(result.reason)} />;
  }

  if (result.status === "unavailable") {
    return <DashboardUnavailable message="Farm records could not be loaded. Confirm the database connection and try again." />;
  }

  return <DashboardView data={result.data} />;
}
