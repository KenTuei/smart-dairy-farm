import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { getHealthEpisodeDetail } from "@/backend/health/queries";
import { HealthEpisodeDetails } from "@/frontend/health/health-timeline";

async function EpisodeData({ params }: { params: Promise<{ episodeId: string }> }) {
  await io();
  const { episodeId } = await params;
  const result = await getHealthEpisodeDetail(episodeId);
  if (result.status === "invalid-id" || result.status === "not-found") notFound();
  if (result.status !== "ready") return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Episode details could not be loaded. Check your farm access and database connection, then try again.</p></main>;
  return <HealthEpisodeDetails episode={result.data} />;
}

export default function HealthEpisodePage({ params }: { params: Promise<{ episodeId: string }> }) {
  return <Suspense fallback={<main role="status" className="mx-auto max-w-5xl px-4 py-8 text-sm text-forest sm:px-6">Loading health episode…</main>}><EpisodeData params={params} /></Suspense>;
}
