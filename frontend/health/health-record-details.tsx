"use client";

import { useActionState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  correctAnimalHealthEpisode,
  correctHealthFollowUp,
  correctHealthTreatment,
  correctPreventiveCareRecord,
  correctTreatmentAdministration,
  correctVeterinaryVisit,
  softDeleteAnimalHealthEpisode,
  softDeleteHealthFollowUp,
  softDeleteHealthTreatment,
  softDeletePreventiveCareRecord,
  softDeleteTreatmentAdministration,
  softDeleteVeterinaryVisit,
  type HealthActionState,
} from "@/backend/health/actions";
import { initializeReminderFromLegacyCare } from "@/backend/health/reminder-actions";

type RecordType = "AnimalHealthEpisode" | "VeterinaryVisit" | "HealthTreatment" | "TreatmentAdministration" | "PreventiveCareRecord" | "HealthFollowUp";
type DetailData = {
  recordType: RecordType;
  recordId: string;
  animal: { id: string; animalCode: string; name: string | null; status: string };
  values: Record<string, unknown>;
  updatedAt: Date;
  deletedAt: Date | null;
  deletedByUserId: string | null;
  canCorrect: boolean;
  canDelete: boolean;
  canInitializeLegacyReminder: boolean;
  auditHistory: { id: string; action: string; actorUserId: string | null; actorName: string | null; createdAt: Date; details: unknown }[];
};

type FieldSpec = { name: string; label: string; type?: "text" | "textarea" | "date" | "datetime-local" | "select"; options?: string[]; required?: boolean };
const correctionFields: Record<RecordType, FieldSpec[]> = {
  AnimalHealthEpisode: [
    { name: "observedAt", label: "Observed date and time (Africa/Nairobi)", type: "datetime-local", required: true },
    { name: "severity", label: "Severity", type: "select", options: ["MILD", "MODERATE", "SEVERE", "CRITICAL"] },
    { name: "symptoms", label: "Symptoms", type: "textarea", required: true },
    { name: "observations", label: "Observations", type: "textarea" },
    { name: "status", label: "Episode status", type: "select", options: ["OPEN", "MONITORING", "RECOVERED", "CLOSED"], required: true },
  ],
  VeterinaryVisit: [
    { name: "visitedAt", label: "Visit date and time (Africa/Nairobi)", type: "datetime-local", required: true },
    { name: "providerName", label: "Provider name" }, { name: "clinicName", label: "Clinic name" }, { name: "providerContact", label: "Provider contact" },
    { name: "findings", label: "Findings", type: "textarea", required: true }, { name: "diagnosis", label: "Diagnosis", type: "textarea" }, { name: "recommendations", label: "Recommendations", type: "textarea" },
  ],
  HealthTreatment: [
    { name: "treatmentName", label: "Treatment name", required: true }, { name: "medicationName", label: "Medication name" }, { name: "dosage", label: "Dosage" },
    { name: "route", label: "Route" }, { name: "frequency", label: "Frequency" }, { name: "startDate", label: "Start date", type: "date", required: true },
    { name: "endDate", label: "End date" , type: "date"}, { name: "instructions", label: "Instructions", type: "textarea" },
  ],
  TreatmentAdministration: [
    { name: "administeredAt", label: "Administered date and time (Africa/Nairobi)", type: "datetime-local", required: true }, { name: "dose", label: "Dose" }, { name: "notes", label: "Notes", type: "textarea" },
  ],
  PreventiveCareRecord: [
    { name: "careType", label: "Care type", type: "select", options: ["VACCINATION", "DEWORMING", "TICK_CONTROL", "PARASITE_CONTROL", "OTHER"], required: true },
    { name: "productName", label: "Product name" }, { name: "productBatch", label: "Product batch" }, { name: "administeredAt", label: "Administered date and time (Africa/Nairobi)", type: "datetime-local", required: true },
    { name: "nextDueAt", label: "Next due date and time (Africa/Nairobi)", type: "datetime-local" }, { name: "notes", label: "Notes", type: "textarea" },
  ],
  HealthFollowUp: [
    { name: "scheduledAt", label: "Scheduled date and time (Africa/Nairobi)", type: "datetime-local", required: true }, { name: "completedAt", label: "Completed date and time (Africa/Nairobi)", type: "datetime-local" },
    { name: "observations", label: "Observations", type: "textarea" }, { name: "outcome", label: "Outcome", type: "select", options: ["IMPROVING", "NO_CHANGE", "WORSENED", "RECOVERED", "OTHER"] },
  ],
};
const actions = {
  AnimalHealthEpisode: correctAnimalHealthEpisode,
  VeterinaryVisit: correctVeterinaryVisit,
  HealthTreatment: correctHealthTreatment,
  TreatmentAdministration: correctTreatmentAdministration,
  PreventiveCareRecord: correctPreventiveCareRecord,
  HealthFollowUp: correctHealthFollowUp,
};
const deletionActions = {
  AnimalHealthEpisode: softDeleteAnimalHealthEpisode,
  VeterinaryVisit: softDeleteVeterinaryVisit,
  HealthTreatment: softDeleteHealthTreatment,
  TreatmentAdministration: softDeleteTreatmentAdministration,
  PreventiveCareRecord: softDeletePreventiveCareRecord,
  HealthFollowUp: softDeleteHealthFollowUp,
};
const labels: Record<string, string> = {
  observedAt: "Observed at", severity: "Severity", symptoms: "Symptoms", observations: "Observations", status: "Status",
  visitedAt: "Visited at", providerName: "Provider", clinicName: "Clinic", providerContact: "Provider contact", findings: "Findings", diagnosis: "Diagnosis", recommendations: "Recommendations",
  treatmentName: "Treatment", medicationName: "Medication", dosage: "Dosage", route: "Route", frequency: "Frequency", startDate: "Start date", endDate: "End date", instructions: "Instructions",
  administeredAt: "Administered at", dose: "Dose", notes: "Notes", careType: "Care type", productName: "Product", productBatch: "Product batch", nextDueAt: "Next due",
  scheduledAt: "Scheduled at", completedAt: "Completed at", outcome: "Outcome",
};

function inputValue(value: unknown, type?: FieldSpec["type"]): string {
  if (value === null || value === undefined) return "";
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  if (type === "date" && date && !Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  if (type === "datetime-local" && date && !Number.isNaN(date.getTime())) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
    const part = (name: string) => parts.find((item) => item.type === name)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
  }
  return value instanceof Date ? value.toISOString() : String(value);
}

function printable(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value)) return new Date(value).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
  return String(value);
}

function HistoryValues({ title, value }: { title: string; value: unknown }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return <p className="text-xs text-muted">{title}: history snapshot unavailable.</p>;
  return <div><h4 className="text-xs font-semibold text-forest-dark">{title}</h4><dl className="mt-1 grid gap-x-3 gap-y-1 sm:grid-cols-2">{Object.entries(value).map(([field, fieldValue]) => <div key={field} className="text-xs"><dt className="inline font-medium">{labels[field] ?? field}: </dt><dd className="inline break-words text-muted">{printable(fieldValue)}</dd></div>)}</dl></div>;
}

function CorrectionForm({ data }: { data: DetailData }) {
  const [state, action, pending] = useActionState(actions[data.recordType], { success: false, message: "" } satisfies HealthActionState);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  function confirmCorrection(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Save this correction? The previous and corrected values will remain in the correction history.")) event.preventDefault();
    if (event.defaultPrevented) return;
    const form = event.currentTarget;
    for (const input of form.querySelectorAll<HTMLInputElement>("[data-nairobi-field]")) {
      const name = input.dataset.nairobiField;
      const hidden = name ? form.elements.namedItem(name) : null;
      if (hidden instanceof HTMLInputElement) hidden.value = input.value ? `${input.value}:00+03:00` : "";
    }
  }
  return <details className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5"><summary className="cursor-pointer font-semibold text-forest-dark">Correct this record</summary><p className="mt-3 text-sm leading-6 text-muted">The original submitter and animal relationship cannot be changed. The correction reason and before/after values are retained.</p>
    <form action={action} onSubmit={confirmCorrection} className="mt-4 grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="recordId" value={data.recordId} /><input type="hidden" name="expectedUpdatedAt" value={data.updatedAt.toISOString()} />
      {correctionFields[data.recordType].map((field) => <label key={field.name} className={`block text-xs font-semibold text-forest-dark ${field.type === "textarea" ? "sm:col-span-2" : ""}`}>{field.label}
        {field.type === "select" ? <select name={field.name} required={field.required} defaultValue={inputValue(data.values[field.name])} className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 text-sm"><option value="">Not recorded</option>{field.options?.map((option) => <option key={option} value={option}>{option}</option>)}</select>
          : field.type === "textarea" ? <textarea name={field.name} required={field.required} defaultValue={inputValue(data.values[field.name])} rows={3} className="mt-1.5 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm" />
            : <><input name={field.type === "datetime-local" ? undefined : field.name} data-nairobi-field={field.type === "datetime-local" ? field.name : undefined} type={field.type ?? "text"} required={field.required} defaultValue={inputValue(data.values[field.name], field.type)} className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 text-sm" />{field.type === "datetime-local" && <input type="hidden" name={field.name} />}</>}
      </label>)}
      <label className="block text-xs font-semibold text-forest-dark sm:col-span-2">Required correction reason<textarea name="correctionReason" required minLength={1} maxLength={1000} rows={3} className="mt-1.5 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm" /></label>
      {state.fieldErrors && <ul className="space-y-1 text-xs text-red-700 sm:col-span-2">{Object.entries(state.fieldErrors).flatMap(([field, errors]) => errors.map((error, index) => <li key={`${field}-${index}`}>{error}</li>))}</ul>}
      {state.message && <p role={state.success ? "status" : "alert"} className={`rounded-xl p-3 text-sm sm:col-span-2 ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2">{pending ? "Saving correction…" : "Save correction"}</button>
    </form>
  </details>;
}

function SoftDeleteForm({ data }: { data: DetailData }) {
  const [state, action, pending] = useActionState(deletionActions[data.recordType], { success: false, message: "" } satisfies HealthActionState);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Soft-delete this record? It will be excluded from normal timelines and counts, while its values and reason remain in the audit history.")) event.preventDefault();
  }
  return <details className="rounded-2xl border border-red-200 bg-white p-4 shadow-sm sm:p-5"><summary className="cursor-pointer font-semibold text-red-800">Soft-delete this record</summary><p className="mt-3 text-sm leading-6 text-muted">The record will not be physically removed. Enter a reason for the farm audit history.</p>
    <form action={action} onSubmit={confirmDeletion} className="mt-4 space-y-3">
      <input type="hidden" name="recordId" value={data.recordId} /><input type="hidden" name="expectedUpdatedAt" value={data.updatedAt.toISOString()} />
      <label className="block text-xs font-semibold text-forest-dark">Required deletion reason<textarea name="deletionReason" required minLength={1} maxLength={1000} rows={3} className="mt-1.5 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm" /></label>
      {state.fieldErrors && <ul className="space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, errors]) => errors.map((error, index) => <li key={`${field}-${index}`}>{error}</li>))}</ul>}
      {state.message && <p role={state.success ? "status" : "alert"} className={`rounded-xl p-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending} className="min-h-11 rounded-xl border border-red-300 px-4 text-sm font-semibold text-red-800 disabled:opacity-60">{pending ? "Deleting record…" : "Soft-delete record"}</button>
    </form>
  </details>;
}

function InitializeLegacyReminderForm({ data }: { data: DetailData }) {
  const [state, action, pending] = useActionState(initializeReminderFromLegacyCare, { success: false, message: "" } satisfies HealthActionState);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  return <details className="rounded-2xl border border-sage/50 bg-white p-4 shadow-sm sm:p-5"><summary className="cursor-pointer font-semibold text-forest-dark">Review this legacy next-due date</summary><p className="mt-2 text-sm text-muted">This old next-due value is not automatically treated as an active reminder. Review the care history and initialize a separate reminder only if it is still appropriate.</p><form action={action} className="mt-3 space-y-3"><input type="hidden" name="sourceRecordId" value={data.recordId} /><label className="block text-xs font-semibold text-forest-dark">Required review reason<textarea required name="reason" maxLength={1000} rows={3} className="mt-1.5 w-full rounded-xl border border-border px-3 py-2.5 text-sm" /></label>{state.fieldErrors && <ul className="text-xs text-red-700">{Object.values(state.fieldErrors).flat().map((error, index) => <li key={index}>{error}</li>)}</ul>}{state.message && <p role={state.success ? "status" : "alert"} className="rounded-xl bg-background p-3 text-sm">{state.message}</p>}<button disabled={pending} className="min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Initializing…" : "Initialize reviewed reminder"}</button></form></details>;
}

export function HealthRecordDetails({ data }: { data: DetailData }) {
  const title = data.recordType.replace(/([a-z])([A-Z])/g, "$1 $2");
  return <main className="mx-auto w-full max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
    <header className="rounded-3xl bg-forest-dark p-5 text-white sm:p-7"><p className="text-xs font-semibold uppercase tracking-wide text-[#d4e1d1]">{data.animal.animalCode}{data.animal.name ? ` · ${data.animal.name}` : ""}</p><h1 className="mt-2 text-2xl font-semibold">{title}</h1><p className="mt-2 text-sm text-white/75">Animal status: {data.animal.status.toLowerCase()} · The record’s original animal and submitter remain unchanged.</p>{data.deletedAt && <p role="status" className="mt-3 rounded-xl bg-white/10 p-3 text-sm">This record was soft-deleted on {data.deletedAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}. It is retained for audit review.</p>}</header>
    <section className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5"><h2 className="font-semibold text-forest-dark">Current record</h2><dl className="mt-3 grid gap-3 sm:grid-cols-2">{correctionFields[data.recordType].map((field) => <div key={field.name}><dt className="text-xs font-semibold text-muted">{field.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{printable(data.values[field.name])}</dd></div>)}</dl></section>
    {data.canCorrect && <CorrectionForm data={data} />}
    {data.canDelete && <SoftDeleteForm data={data} />}
    {data.canInitializeLegacyReminder && <InitializeLegacyReminderForm data={data} />}
    <section className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5"><h2 className="font-semibold text-forest-dark">Correction and deletion history</h2>{data.auditHistory.length ? <ol className="mt-3 space-y-4">{data.auditHistory.map((entry, index) => {
      const details = entry.details && typeof entry.details === "object" && !Array.isArray(entry.details) ? entry.details as Record<string, unknown> : {};
      const deleted = entry.action === "HEALTH_RECORD_SOFT_DELETED";
      return <li key={entry.id} className="rounded-xl bg-background p-3 sm:p-4"><p className="text-xs font-semibold text-forest-dark">{deleted ? "Soft deletion" : `Correction ${index + 1}`} · {entry.actorName ?? "Former user"} · {entry.createdAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p><p className="mt-2 whitespace-pre-wrap text-sm"><span className="font-medium">Reason: </span>{String(deleted ? details.deletionReason ?? "Reason unavailable" : details.correctionReason ?? "Reason unavailable")}</p>{deleted ? <div className="mt-3"><HistoryValues title="Retained record snapshot" value={details.snapshot} /></div> : <div className="mt-3 grid gap-3 sm:grid-cols-2"><HistoryValues title="Before" value={details.before} /><HistoryValues title="After" value={details.after} /></div>}</li>;
    })}</ol> : <p className="mt-2 text-sm text-muted">No correction or deletion history has been recorded.</p>}</section>
  </main>;
}
