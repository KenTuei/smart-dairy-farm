import { Suspense } from "react";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { getHealthRecordDetail } from "@/backend/health/queries";
import { HealthRecordDetails } from "@/frontend/health/health-record-details";

async function RecordData({ params }: { params: Promise<{ recordType: string; recordId: string }> }) {
  await io();
  const { recordType, recordId } = await params;
  const result = await getHealthRecordDetail(recordType, recordId);
  if (result.status === "not-found" || result.status === "invalid-id") notFound();
  if (result.status !== "ready") return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Health record details could not be loaded. Check your farm access and database connection, then try again.</p></main>;
  return <HealthRecordDetails data={result.data} />;
}

export default function HealthRecordPage({ params }: { params: Promise<{ recordType: string; recordId: string }> }) {
  return <Suspense fallback={<main role="status" className="mx-auto max-w-5xl px-4 py-8 text-sm text-forest sm:px-6">Loading health record…</main>}><RecordData params={params} /></Suspense>;
}
