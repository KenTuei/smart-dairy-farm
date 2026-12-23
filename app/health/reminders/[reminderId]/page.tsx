import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { getPreventiveCareReminderDetail } from "@/backend/health/queries";
import { PreventiveCareReminderDetail } from "@/frontend/health/preventive-care-reminders";

type PageProps = { params: Promise<{ reminderId: string }> };

async function ReminderData({ params }: PageProps) {
  await io();
  const { reminderId } = await params;
  const result = await getPreventiveCareReminderDetail(reminderId);
  if (result.status === "not-found" || result.status === "invalid-id") notFound();
  if (result.status !== "ready") return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">{result.status === "denied" ? "Your farm role does not permit access to health records." : "Reminder history could not be loaded. Check farm access and try again."}</p></main>;
  return <PreventiveCareReminderDetail data={result.data} />;
}

export default function PreventiveCareReminderDetailPage(props: PageProps) {
  return <Suspense fallback={<main role="status" className="mx-auto min-h-[60vh] max-w-4xl px-4 py-8 text-sm text-forest sm:px-6">Loading reminder history…</main>}><ReminderData {...props} /></Suspense>;
}
