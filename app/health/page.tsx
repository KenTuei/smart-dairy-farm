import { Suspense } from "react";
import { io } from "next/cache";
import { getHealthFormOptions, getHealthOverview } from "@/backend/health/queries";
import { HealthOverview, HealthUnavailable } from "@/frontend/health/health-overview";

type HealthPageProps = { searchParams: Promise<{ animalId?: string | string[]; animalSearch?: string | string[] }> };

async function HealthData({ searchParams }: HealthPageProps) {
  await io();
  const params = await searchParams;
  const animalId = typeof params.animalId === "string" && params.animalId.trim() ? params.animalId : undefined;
  const animalSearch = typeof params.animalSearch === "string" ? params.animalSearch : undefined;
  const [overview, options] = await Promise.all([getHealthOverview(), getHealthFormOptions({ animalId, animalSearch })]);
  if (overview.status !== "ready") return <HealthUnavailable message={overview.status === "denied" ? "Your farm role does not permit access to health records." : "Health records could not be loaded. Check farm authorization and the database connection, then try again."} />;
  if (options.status !== "ready") return <HealthUnavailable message={options.status === "not-found" ? "That animal is not available in the active farm." : "Animal and parent options could not be loaded. Try again or clear the animal selection."} />;
  return <HealthOverview overview={overview.data} formData={options.data} />;
}

export default function HealthPage(props: HealthPageProps) {
  return <Suspense fallback={<main role="status" className="mx-auto min-h-[60vh] max-w-7xl px-4 py-8 text-sm text-forest sm:px-6">Loading farm health records…</main>}><HealthData {...props} /></Suspense>;
}
