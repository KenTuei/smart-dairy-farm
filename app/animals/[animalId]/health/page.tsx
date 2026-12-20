import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { getAnimalHealthTimeline, getHealthFormOptions } from "@/backend/health/queries";
import { HealthTimeline } from "@/frontend/health/health-timeline";

type PageProps = { params: Promise<{ animalId: string }>; searchParams: Promise<{ page?: string | string[] }> };

async function TimelineData({ params, searchParams }: PageProps) {
  await io();
  const [{ animalId }, search] = await Promise.all([params, searchParams]);
  const rawPage = Array.isArray(search.page) ? "" : search.page;
  const [timeline, animal] = await Promise.all([
    getAnimalHealthTimeline(animalId, { page: rawPage || 1, pageSize: 25 }),
    getHealthFormOptions({ animalId }),
  ]);
  if (timeline.status === "invalid-input" || timeline.status === "not-found" || animal.status === "not-found") notFound();
  if (timeline.status !== "ready" || animal.status !== "ready" || !animal.data.selectedAnimal) {
    return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Animal health history could not be loaded. Check your farm access and database connection, then try again.</p></main>;
  }
  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8"><p className="mb-3 text-xs font-semibold uppercase tracking-wide text-sage">{animal.data.selectedAnimal.animalCode}{animal.data.selectedAnimal.name ? ` · ${animal.data.selectedAnimal.name}` : ""}</p><HealthTimeline data={timeline.data} /></main>;
}

export default function AnimalHealthTimelinePage(props: PageProps) {
  return <Suspense fallback={<main role="status" className="mx-auto max-w-5xl px-4 py-8 text-sm text-forest sm:px-6">Loading animal health history…</main>}><TimelineData {...props} /></Suspense>;
}
