import { Suspense } from "react";
import { io } from "next/cache";
import { getUpcomingPreventiveCare } from "@/backend/health/queries";
import { PreventiveCareReminderList } from "@/frontend/health/preventive-care-reminder-list";

type PageProps = { searchParams: Promise<{ bucket?: string | string[]; animalId?: string | string[]; page?: string | string[] }> };

async function ReminderListData({ searchParams }: PageProps) {
  await io();
  const params = await searchParams;
  const bucket = typeof params.bucket === "string" && ["upcoming", "due-today", "overdue", "history"].includes(params.bucket) ? params.bucket as "upcoming" | "due-today" | "overdue" | "history" : "upcoming";
  const animalId = typeof params.animalId === "string" ? params.animalId : undefined;
  const page = typeof params.page === "string" ? params.page : 1;
  const result = await getUpcomingPreventiveCare({ bucket, animalId, page, pageSize: 25 });
  return <PreventiveCareReminderList result={result} bucket={bucket} animalId={animalId} />;
}

export default function PreventiveCareRemindersPage(props: PageProps) {
  return <Suspense fallback={<main role="status" className="mx-auto min-h-[60vh] max-w-5xl px-4 py-8 text-sm text-forest sm:px-6">Loading preventive-care reminders…</main>}><ReminderListData {...props} /></Suspense>;
}
