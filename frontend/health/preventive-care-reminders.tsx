"use client";

import Link from "next/link";
import { useActionState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  cancelPreventiveCareReminder,
  completePreventiveCareReminder,
  createPreventiveCarePlan,
  reschedulePreventiveCareReminder,
  setPreventiveCarePlanStatus,
  schedulePreventiveCareOccurrence,
  softDeletePreventiveCareReminder,
  supersedePreventiveCareReminder,
} from "@/backend/health/reminder-actions";
import type { HealthActionState } from "@/backend/health/actions";
import type { PreventiveCareReminderSummary } from "@/backend/health/queries";

type AnimalChoice = { id: string; animalCode: string; name: string | null; status: string };
const initial: HealthActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground";
type ReminderAction = (previous: HealthActionState, formData: FormData) => Promise<HealthActionState>;

export function PreventiveCarePlanForm({ animal }: { animal: AnimalChoice | null }) {
  const [state, action, pending] = useActionState(createPreventiveCarePlan, initial);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  if (!animal) return <p className="rounded-xl border border-dashed border-sage/50 bg-white p-4 text-sm text-muted">Select an active animal above to create a preventive-care plan and its first reminder.</p>;
  if (animal.status !== "ACTIVE") return <p className="rounded-xl border border-border bg-white p-4 text-sm text-muted">Preventive-care plans can only be created for active animals.</p>;
  return <details className="rounded-2xl border border-border bg-white shadow-sm"><summary className="cursor-pointer px-4 py-4 text-sm font-semibold text-forest-dark">Create a preventive-care plan and first reminder</summary><form action={action} className="grid gap-3 border-t border-border p-4 sm:grid-cols-2 sm:p-5">
    <input type="hidden" name="animalId" value={animal.id} />
    <label className="text-xs font-semibold text-forest-dark">Care type<select required name="careType" className={inputClass}><option value="">Choose…</option>{["VACCINATION", "DEWORMING", "TICK_CONTROL", "PARASITE_CONTROL", "OTHER"].map((type) => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></label>
    <label className="text-xs font-semibold text-forest-dark">Plan description<input required name="description" maxLength={200} className={inputClass} /></label>
    <label className="text-xs font-semibold text-forest-dark">Product (optional)<input name="productName" maxLength={200} className={inputClass} /></label>
    <label className="text-xs font-semibold text-forest-dark">Product reference (optional)<input name="productReference" maxLength={120} className={inputClass} /></label>
    <label className="text-xs font-semibold text-forest-dark">First due date<input required type="date" name="initialDueDate" className={inputClass} /></label>
    <div className="grid grid-cols-2 gap-2"><label className="text-xs font-semibold text-forest-dark">Repeat every (optional)<input type="number" name="recurrenceInterval" min="1" max="3650" className={inputClass} /></label><label className="text-xs font-semibold text-forest-dark">Unit<select name="recurrenceUnit" className={inputClass}><option value="">One-time</option>{["DAYS", "WEEKS", "MONTHS", "YEARS"].map((unit) => <option key={unit}>{unit}</option>)}</select></label></div>
    {state.fieldErrors && <ul className="text-xs text-red-700 sm:col-span-2">{Object.entries(state.fieldErrors).flatMap(([field, errors]) => (errors as string[]).map((error, index) => <li key={`${field}-${index}`}>{field}: {error}</li>))}</ul>}
    {state.message && <p role={state.success ? "status" : "alert"} className="rounded-xl bg-background p-3 text-sm sm:col-span-2">{state.message}</p>}
    <button disabled={pending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2">{pending ? "Saving plan…" : "Create plan and reminder"}</button>
  </form></details>;
}

function ReminderList({ title, bucket, items, empty }: { title: string; bucket: string; items: PreventiveCareReminderSummary[]; empty: string }) {
  return <section className="mt-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-forest-dark">{title}</h3><Link href={`/health/reminders?bucket=${bucket}`} className="min-h-9 inline-flex items-center text-xs font-semibold text-forest hover:underline">View list and history →</Link></div>{items.length ? <ul className="mt-2 divide-y divide-border">{items.map((reminder) => <li key={reminder.id} className="py-3"><Link href={`/health/reminders/${reminder.id}`} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-forest"><span className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-forest-dark"><span>{reminder.animal.animalCode}{reminder.animal.name ? ` · ${reminder.animal.name}` : ""} · {reminder.plan.careType.replaceAll("_", " ")}</span><time dateTime={reminder.dueDate.toISOString()}>{reminder.dueDate.toLocaleDateString("en-KE", { dateStyle: "medium", timeZone: "UTC" })}</time></span><span className="mt-1 block text-xs text-muted">{reminder.plan.description}{reminder.plan.productName ? ` · ${reminder.plan.productName}` : ""}</span></Link></li>)}</ul> : <p className="mt-2 rounded-xl border border-dashed border-sage/50 p-3 text-sm text-muted">{empty}</p>}</section>;
}

export function PreventiveCareReminderLists({ reminders }: { reminders: { upcoming: PreventiveCareReminderSummary[]; dueToday: PreventiveCareReminderSummary[]; overdue: PreventiveCareReminderSummary[] } }) {
  return <div className="mt-2 grid gap-4 lg:grid-cols-3"><ReminderList title="Due today" bucket="due-today" items={reminders.dueToday} empty="No reminders are due today." /><ReminderList title="Overdue" bucket="overdue" items={reminders.overdue} empty="No overdue reminders." /><ReminderList title="Upcoming" bucket="upcoming" items={reminders.upcoming} empty="No upcoming reminders." /></div>;
}

function MutationPanel({ title, actionFn, reminder, mode }: { title: string; actionFn: ReminderAction; reminder: { id: string; updatedAt: Date }; mode: "complete" | "reschedule" | "cancel" | "supersede" | "delete" }) {
  const [state, action, pending] = useActionState(actionFn, initial);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  function submit(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm(mode === "complete" ? "Record the actual care and complete this reminder?" : mode === "delete" ? "Soft-delete this reminder? Its history will remain available to OWNER." : `Confirm ${mode} of this reminder?`)) event.preventDefault();
    if (event.defaultPrevented) return;
    for (const input of event.currentTarget.querySelectorAll<HTMLInputElement>("[data-nairobi-field]")) {
      const hidden = event.currentTarget.elements.namedItem(input.dataset.nairobiField ?? "");
      if (hidden instanceof HTMLInputElement) hidden.value = input.value ? `${input.value}:00+03:00` : "";
    }
  }
  return <details className="rounded-xl border border-border bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-forest-dark">{title}</summary><form action={action} onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2"><input type="hidden" name={mode === "delete" ? "recordId" : "reminderId"} value={reminder.id} />{mode !== "complete" && <input type="hidden" name="expectedUpdatedAt" value={reminder.updatedAt.toISOString()} />}
    {mode === "complete" && <><label className="text-xs font-semibold">Actual administration time (Africa/Nairobi)<input required type="datetime-local" data-nairobi-field="administeredAt" className={inputClass} /><input type="hidden" name="administeredAt" /></label><label className="text-xs font-semibold">Product<input name="productName" maxLength={200} className={inputClass} /></label><label className="text-xs font-semibold">Batch/reference<input name="productBatch" maxLength={120} className={inputClass} /></label><label className="text-xs font-semibold">Notes<textarea name="notes" maxLength={3000} className={inputClass} /></label></>}
    {mode === "reschedule" && <label className="text-xs font-semibold">New due date<input required type="date" name="dueDate" className={inputClass} /></label>}
    {mode === "supersede" && <label className="text-xs font-semibold">Replacement due date<input required type="date" name="replacementDueDate" className={inputClass} /></label>}
    {mode !== "complete" && <label className="text-xs font-semibold sm:col-span-2">Required reason<textarea required name={mode === "delete" ? "deletionReason" : "reason"} minLength={1} maxLength={1000} rows={3} className={inputClass} /></label>}
    {state.fieldErrors && <ul className="text-xs text-red-700 sm:col-span-2">{Object.entries(state.fieldErrors).flatMap(([field, errors]) => (errors as string[]).map((error, index) => <li key={`${field}-${index}`}>{field}: {error}</li>))}</ul>}{state.message && <p role={state.success ? "status" : "alert"} className="rounded-lg bg-background p-3 text-sm sm:col-span-2">{state.message}</p>}
    <button disabled={pending} className="min-h-10 rounded-lg bg-forest px-3 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2">{pending ? "Saving…" : title}</button>
  </form></details>;
}

function PlanStatusPanel({ plan, status }: { plan: { id: string; updatedAt: Date }; status: "ACTIVE" | "PAUSED" | "DEACTIVATED" }) {
  const [state, action, pending] = useActionState(setPreventiveCarePlanStatus, initial);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  const label = status === "ACTIVE" ? "Resume plan" : status === "PAUSED" ? "Pause plan" : "Deactivate plan";
  return <form action={action} className="grid gap-2 rounded-xl border border-border bg-white p-3 sm:grid-cols-2"><input type="hidden" name="planId" value={plan.id} /><input type="hidden" name="expectedUpdatedAt" value={plan.updatedAt.toISOString()} /><input type="hidden" name="status" value={status} /><label className="text-xs font-semibold">Required reason<textarea required name="reason" maxLength={1000} className={inputClass} /></label><div className="self-end"><button disabled={pending} className="min-h-10 rounded-lg bg-forest px-3 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Saving…" : label}</button></div>{state.fieldErrors && <ul className="text-xs text-red-700 sm:col-span-2">{(Object.values(state.fieldErrors).flat() as string[]).map((error, index) => <li key={index}>{error}</li>)}</ul>}{state.message && <p role={state.success ? "status" : "alert"} className="text-sm sm:col-span-2">{state.message}</p>}</form>;
}

function ScheduleOccurrencePanel({ plan }: { plan: { id: string } }) {
  const [state, action, pending] = useActionState(schedulePreventiveCareOccurrence, initial);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);
  return <form action={action} className="grid gap-2 rounded-xl border border-border bg-white p-3 sm:grid-cols-2"><input type="hidden" name="planId" value={plan.id} /><label className="text-xs font-semibold">Next due date<input required type="date" name="dueDate" className={inputClass} /></label><label className="text-xs font-semibold">Required review reason<textarea required name="reason" maxLength={1000} className={inputClass} /></label><button disabled={pending} className="min-h-10 rounded-lg bg-forest px-3 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-2">{pending ? "Scheduling…" : "Schedule reviewed occurrence"}</button>{state.fieldErrors && <ul className="text-xs text-red-700 sm:col-span-2">{(Object.values(state.fieldErrors).flat() as string[]).map((error, index) => <li key={index}>{error}</li>)}</ul>}{state.message && <p role={state.success ? "status" : "alert"} className="text-sm sm:col-span-2">{state.message}</p>}</form>;
}

type ReminderDetail = {
  reminder: { id: string; dueDate: Date; status: string; updatedAt: Date; deletedAt: Date | null; preventiveCareRecordId: string | null; completedAt: Date | null; plan: { id: string; careType: string; description: string; productName: string | null; productReference: string | null; status: string; recurrenceInterval: number | null; recurrenceUnit: string | null; updatedAt: Date }; animal: AnimalChoice; completedRecord: { id: string; careType: string; administeredAt: Date; productName: string | null; productBatch: string | null; notes: string | null; deletedAt: Date | null } | null };
  canManage: boolean; canManagePlan: boolean; canSoftDelete: boolean; canScheduleNext: boolean;
  auditHistory: { id: string; action: string; actorName: string | null; createdAt: Date; details: unknown }[];
};

export function PreventiveCareReminderDetail({ data }: { data: ReminderDetail }) {
  const reminder = data.reminder;
  const { plan, animal, completedRecord } = reminder;
  const date = (value: Date) => value.toLocaleDateString("en-KE", { dateStyle: "medium", timeZone: "UTC" });
  return <main className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-8"><Link href={`/animals/${animal.id}/health`} className="inline-flex min-h-10 items-center text-sm font-semibold text-forest hover:underline">← Animal health history</Link>
    <header className="rounded-3xl bg-forest-dark p-5 text-white sm:p-7"><p className="text-xs font-semibold uppercase tracking-wide text-[#d4e1d1]">{animal.animalCode}{animal.name ? ` · ${animal.name}` : ""}</p><h1 className="mt-2 text-2xl font-semibold">Preventive-care reminder</h1><p className="mt-2 text-sm text-white/80">{plan.careType.replaceAll("_", " ")} · Due {date(reminder.dueDate)} · {reminder.status.toLowerCase()}{reminder.deletedAt ? " · soft-deleted" : ""}</p><p className="mt-2 text-sm text-white/80">{plan.description}{plan.productName ? ` · ${plan.productName}` : ""}</p><p className="mt-1 text-xs text-white/70">Plan: {plan.status.toLowerCase()}{plan.recurrenceInterval && plan.recurrenceUnit ? ` · repeats every ${plan.recurrenceInterval} ${plan.recurrenceUnit.toLowerCase()}` : " · one-time"}</p>{animal.status !== "ACTIVE" && <p className="mt-3 rounded-xl bg-white/10 p-3 text-sm">This animal is inactive. This reminder is retained for history and cannot be acted on.</p>}</header>
    {completedRecord && <section className="rounded-2xl border border-border bg-white p-4"><h2 className="font-semibold text-forest-dark">Actual care record</h2><p className="mt-2 text-sm">{completedRecord.careType.replaceAll("_", " ")} recorded {completedRecord.administeredAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}{completedRecord.productName ? ` · ${completedRecord.productName}` : ""}</p>{completedRecord.deletedAt && <p className="mt-2 text-xs text-amber-800">The linked care record was soft-deleted and remains in its audit history.</p>}<Link href={`/health/records/PreventiveCareRecord/${completedRecord.id}`} className="mt-2 inline-flex min-h-9 items-center text-xs font-semibold text-forest hover:underline">Open actual care record and audit history →</Link></section>}
    {data.canManage && <section className="space-y-2 rounded-2xl border border-border bg-background p-4"><h2 className="font-semibold text-forest-dark">Reminder actions</h2><MutationPanel title="Record actual care and complete" actionFn={completePreventiveCareReminder} reminder={reminder} mode="complete" /><MutationPanel title="Reschedule" actionFn={reschedulePreventiveCareReminder} reminder={reminder} mode="reschedule" /><MutationPanel title="Cancel" actionFn={cancelPreventiveCareReminder} reminder={reminder} mode="cancel" /><MutationPanel title="Supersede with replacement" actionFn={supersedePreventiveCareReminder} reminder={reminder} mode="supersede" /></section>}
    {data.canManagePlan && <section className="space-y-2 rounded-2xl border border-border bg-background p-4"><h2 className="font-semibold text-forest-dark">Plan state</h2>{(["ACTIVE", "PAUSED", "DEACTIVATED"] as const).filter((status) => status !== plan.status).map((status) => <PlanStatusPanel key={status} plan={plan} status={status} />)}</section>}
    {data.canScheduleNext && <section className="space-y-2 rounded-2xl border border-border bg-background p-4"><h2 className="font-semibold text-forest-dark">Review and schedule next occurrence</h2><p className="text-sm text-muted">This plan was paused after an animal status change or has no scheduled occurrence. Scheduling requires an explicit review; prior reminders remain cancelled and are not reactivated.</p><ScheduleOccurrencePanel plan={plan} /></section>}
    {data.canSoftDelete && <MutationPanel title="Remove reminder from active views" actionFn={softDeletePreventiveCareReminder} reminder={reminder} mode="delete" />}
    <section className="rounded-2xl border border-border bg-white p-4 sm:p-5"><h2 className="font-semibold text-forest-dark">Reminder and plan history</h2>{data.auditHistory.length ? <ol className="mt-3 space-y-3">{data.auditHistory.map((entry) => { const details = entry.details && typeof entry.details === "object" ? entry.details as Record<string, unknown> : {}; const before = details.before && typeof details.before === "object" ? details.before as Record<string, unknown> : {}; const after = details.after && typeof details.after === "object" ? details.after as Record<string, unknown> : {}; const beforeStatus = typeof before.status === "string" ? before.status : null; const afterStatus = typeof after.status === "string" ? after.status : null; return <li key={entry.id} className="rounded-xl bg-background p-3"><p className="text-xs font-semibold text-forest-dark">{entry.action.replaceAll("_", " ")} · {entry.actorName ?? "Former user"} · {entry.createdAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</p>{beforeStatus && afterStatus && <p className="mt-1 text-sm">Plan status: {beforeStatus.toLowerCase()} → {afterStatus.toLowerCase()}</p>}{typeof details.reason === "string" && <p className="mt-1 text-sm">Reason: {details.reason}</p>}{typeof details.dueDate === "string" && <p className="mt-1 text-xs text-muted">Due date: {details.dueDate}</p>}{typeof details.replacementReminderId === "string" && <Link href={`/health/reminders/${details.replacementReminderId}`} className="mt-1 inline-flex min-h-8 items-center text-xs font-semibold text-forest hover:underline">Open replacement reminder →</Link>}{typeof details.previousReminderId === "string" && <Link href={`/health/reminders/${details.previousReminderId}`} className="mt-1 inline-flex min-h-8 items-center text-xs font-semibold text-forest hover:underline">Open previous reminder →</Link>}</li>; })}</ol> : <p className="mt-2 text-sm text-muted">No reminder or plan changes have been recorded.</p>}</section>
  </main>;
}
