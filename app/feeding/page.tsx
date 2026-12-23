import { Suspense } from "react";
import { io } from "next/cache";
import { getDailyFeedingData } from "@/backend/feeding/queries";
import { getNairobiProductionDate } from "@/backend/milk/validation";
import { DailyFeedingView } from "@/frontend/feeding/daily-feeding-view";

type FeedingPageProps = { searchParams: Promise<{ date?: string | string[] }> };

async function DailyFeedingData({ searchParams }: FeedingPageProps) {
  await io();
  const params = await searchParams;
  const date = Array.isArray(params.date) ? "" : params.date;
  const selectedDate = date || getNairobiProductionDate();
  const result = await getDailyFeedingData(date || undefined);
  return <DailyFeedingView result={result} selectedDate={selectedDate} />;
}

export default function FeedingPage(props: FeedingPageProps) {
  return (
    <Suspense fallback={<main className="mx-auto min-h-[65vh] w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8"><p role="status" className="text-sm font-medium text-forest">Loading feeding records…</p></main>}>
      <DailyFeedingData {...props} />
    </Suspense>
  );
}
