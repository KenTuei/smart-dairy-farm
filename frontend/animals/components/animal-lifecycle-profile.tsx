"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AnimalLifecycleEventType, AnimalStatus } from "@prisma/client";
import {
  correctAnimalLifecycleEvent,
  createAnimalLifecycleEvent,
  type LifecycleActionState,
} from "@/backend/animals/lifecycle-actions";

type LifecycleEventView = {
  id: string;
  eventType: AnimalLifecycleEventType;
  eventDate: Date;
  salePrice: string | null;
  saleCurrency: string | null;
  buyerName: string | null;
  saleDestination: string | null;
  deathCause: string | null;
  transferDestination: string | null;
  receivingParty: string | null;
  reason: string | null;
  circumstances: string | null;
  notes: string | null;
  recordedByUserId: string;
  recordedByName: string;
  createdAt: Date;
  supersedesEventId: string | null;
  correctionReason: string | null;
};

type EffectiveLifecycleEvent = LifecycleEventView & {
  corrected: boolean;
  correctionHistory: LifecycleEventView[];
};

const eventTypes: { value: AnimalLifecycleEventType; label: string }[] = [
  { value: "SALE", label: "Sale" },
  { value: "DEATH", label: "Death" },
  { value: "TRANSFER_OUT", label: "Permanent transfer out" },
  { value: "MISSING", label: "Missing animal" },
  { value: "CULLING", label: "Culling" },
  { value: "MISSING_RECOVERY", label: "Missing-animal recovery" },
];

const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";
const initialState: LifecycleActionState = { success: false, message: "" };

function dateOnly(value: Date) {
  return value.toISOString().slice(0, 10);
}

function dateLabel(value: Date) {
  return new Date(value).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function dateTimeLabel(value: Date) {
  return new Date(value).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
}

function eventLabel(value: AnimalLifecycleEventType) {
  return eventTypes.find((item) => item.value === value)?.label ?? value;
}

function eventDetails(event: LifecycleEventView) {
  const details: string[] = [];
  if (event.eventType === "SALE") {
    if (event.salePrice !== null) details.push(`Sale price: ${event.saleCurrency ?? "KES"} ${event.salePrice}`);
    if (event.buyerName) details.push(`Buyer: ${event.buyerName}`);
    if (event.saleDestination) details.push(`Destination: ${event.saleDestination}`);
  } else if (event.eventType === "DEATH" && event.deathCause) details.push(`Cause: ${event.deathCause}`);
  else if (event.eventType === "TRANSFER_OUT") {
    if (event.transferDestination) details.push(`Destination: ${event.transferDestination}`);
    if (event.receivingParty) details.push(`Receiving party: ${event.receivingParty}`);
    if (event.reason) details.push(`Reason: ${event.reason}`);
  } else if (event.eventType === "MISSING" && event.circumstances) details.push(`Circumstances: ${event.circumstances}`);
  else if ((event.eventType === "CULLING" || event.eventType === "MISSING_RECOVERY") && event.reason) details.push(`Reason: ${event.reason}`);
  if (event.notes) details.push(`Notes: ${event.notes}`);
  return details;
}

function Field({ label, name, type = "text", required = false, defaultValue, maxLength, step }: {
  label: string; name: string; type?: string; required?: boolean; defaultValue?: string; maxLength?: number; step?: string;
}) {
  return <label className="block text-xs font-semibold text-forest-dark">{label}
    <input className={inputClass} name={name} type={type} required={required} defaultValue={defaultValue} maxLength={maxLength} step={step} />
  </label>;
}

function TypeSelect({ value, onChange, options, testId }: {
  value: AnimalLifecycleEventType;
  onChange: (value: AnimalLifecycleEventType) => void;
  options?: typeof eventTypes;
  testId: string;
}) {
  return <label className="block text-xs font-semibold text-forest-dark">Event type
    <select data-testid={testId} name="eventType" value={value} onChange={(event) => onChange(event.target.value as AnimalLifecycleEventType)} className={inputClass}>
      {(options ?? eventTypes).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  </label>;
}

function EventSpecificFields({ type, event }: { type: AnimalLifecycleEventType; event?: LifecycleEventView }) {
  if (type === "SALE") return <div className="grid gap-3 sm:grid-cols-2">
    <Field label="Sale price (optional)" name="salePrice" type="number" step="0.01" defaultValue={event?.salePrice ?? ""} />
    <Field label="Currency" name="saleCurrency" required defaultValue={event?.saleCurrency ?? "KES"} maxLength={3} />
    <Field label="Buyer (optional)" name="buyerName" defaultValue={event?.buyerName ?? ""} maxLength={200} />
    <Field label="Destination (optional)" name="saleDestination" defaultValue={event?.saleDestination ?? ""} maxLength={300} />
  </div>;
  if (type === "DEATH") return <Field label="Cause or reason (optional)" name="deathCause" defaultValue={event?.deathCause ?? ""} maxLength={500} />;
  if (type === "TRANSFER_OUT") return <div className="grid gap-3 sm:grid-cols-2">
    <Field label="Destination farm or location" name="transferDestination" required defaultValue={event?.transferDestination ?? ""} maxLength={300} />
    <Field label="Receiving party (optional)" name="receivingParty" defaultValue={event?.receivingParty ?? ""} maxLength={200} />
    <label className="block text-xs font-semibold text-forest-dark sm:col-span-2">Reason (optional)<textarea className={inputClass} name="reason" rows={2} maxLength={1000} defaultValue={event?.reason ?? ""} /></label>
  </div>;
  if (type === "MISSING") return <label className="block text-xs font-semibold text-forest-dark">Circumstances (optional)<textarea className={inputClass} name="circumstances" rows={2} maxLength={1000} defaultValue={event?.circumstances ?? ""} /></label>;
  return <label className="block text-xs font-semibold text-forest-dark">{type === "CULLING" ? "Culling reason" : "Recovery reason"}<textarea className={inputClass} name="reason" required rows={2} maxLength={1000} defaultValue={event?.reason ?? ""} /></label>;
}

function ActionFeedback({ state }: { state: LifecycleActionState }) {
  return <>
    {state.fieldErrors && <ul className="mt-3 space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
    {state.message && <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-xl px-3.5 py-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
  </>;
}

export function AnimalLifecycleProfile({
  animalId,
  animalCode,
  currentStatus,
  status,
  defaultDate,
  events,
  canManage,
  hasImportedStatus,
}: {
  animalId: string;
  animalCode: string;
  currentStatus: string;
  status: AnimalStatus;
  defaultDate: string;
  events: EffectiveLifecycleEvent[];
  canManage: boolean;
  hasImportedStatus: boolean;
}) {
  const [createState, createFormAction, createPending] = useActionState(createAnimalLifecycleEvent, initialState);
  const [correctState, correctFormAction, correctPending] = useActionState(correctAnimalLifecycleEvent, initialState);
  const [createType, setCreateType] = useState<AnimalLifecycleEventType>("SALE");
  const creationEventTypes = status === "MISSING" ? eventTypes : eventTypes.filter((item) => item.value !== "MISSING_RECOVERY");
  const selectedCreateType = status !== "MISSING" && createType === "MISSING_RECOVERY" ? "SALE" : createType;
  const latest = events.at(-1);
  const [correctionSelection, setCorrectionSelection] = useState({
    eventId: latest?.id ?? null,
    type: latest?.eventType ?? "SALE",
  });
  const correctionType = correctionSelection.eventId === (latest?.id ?? null)
    ? correctionSelection.type
    : latest?.eventType ?? "SALE";
  const router = useRouter();
  const refreshedResult = useRef<string | null>(null);

  useEffect(() => {
    for (const state of [createState, correctState]) {
      if (state.success && state.eventId && refreshedResult.current !== state.eventId) {
        refreshedResult.current = state.eventId;
        router.refresh();
      }
    }
  }, [createState, correctState, router]);

  function confirmSubmit(event: FormEvent<HTMLFormElement>, action: "record" | "correct") {
    const type = new FormData(event.currentTarget).get("eventType");
    const label = eventTypes.find((item) => item.value === type)?.label ?? "lifecycle event";
    if (!window.confirm(action === "record"
      ? `Record this ${label.toLowerCase()} for ${animalCode}? It will update the animal's current status.`
      : `Correct the latest effective lifecycle event for ${animalCode}? The original event will be retained in correction history.`)) {
      event.preventDefault();
    }
  }

  function changeCorrectionType(type: AnimalLifecycleEventType) {
    setCorrectionSelection({ eventId: latest?.id ?? null, type });
  }

  return <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Lifecycle</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Status and lifecycle history</h2></div>
      <span className="inline-flex rounded-full bg-sage-light px-3 py-1.5 text-sm font-semibold text-forest-dark">Current status: {currentStatus}</span>
    </div>
    {hasImportedStatus && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm leading-6 text-amber-950">This animal&apos;s current status was imported. No detailed lifecycle event was recorded during import.</p>}
    {events.length ? <ol className="mt-5 space-y-3">
      {events.map((event, index) => <li key={event.id} className="relative rounded-xl border border-border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-forest-dark">{eventLabel(event.eventType)}</h3>{event.corrected && <span className="rounded-full bg-[#f2f0e6] px-2 py-0.5 text-[10px] font-semibold text-[#665b35]">Corrected</span>}</div>
          <time className="text-xs font-medium text-muted" dateTime={dateOnly(event.eventDate)}>{dateLabel(event.eventDate)}</time>
        </div>
        {eventDetails(event).length > 0 && <ul className="mt-2 space-y-1 text-sm leading-5 text-foreground">{eventDetails(event).map((detail) => <li key={detail}>{detail}</li>)}</ul>}
        <p className="mt-3 text-xs text-muted">Recorded by {event.recordedByName || "Unknown user"} · {dateTimeLabel(event.createdAt)}</p>
        {event.corrected && <details className="mt-3 rounded-lg bg-surface-muted p-3">
          <summary className="cursor-pointer text-xs font-semibold text-forest-dark">Inspect correction history ({event.correctionHistory.length} versions)</summary>
          <ol className="mt-3 space-y-3">
            {event.correctionHistory.map((version, versionIndex) => <li key={version.id} className="border-l-2 border-sage pl-3">
              <p className="text-xs font-semibold text-forest-dark">{versionIndex === event.correctionHistory.length - 1 ? "Current corrected values" : `Previous values · version ${versionIndex + 1}`}</p>
              <p className="mt-1 text-xs text-muted">{eventLabel(version.eventType)} · {dateLabel(version.eventDate)} · recorded by {version.recordedByName || "Unknown user"} on {dateTimeLabel(version.createdAt)}</p>
              {eventDetails(version).map((detail) => <p key={detail} className="mt-1 text-xs leading-5 text-foreground">{detail}</p>)}
              {version.correctionReason && <p className="mt-1 text-xs leading-5 text-muted">Correction reason: {version.correctionReason}</p>}
            </li>)}
          </ol>
        </details>}
        {canManage && latest?.id === event.id && <p className="mt-3 text-xs leading-5 text-muted">Only the latest effective lifecycle event can be corrected. Earlier events cannot be corrected while a later effective event exists.</p>}
        {index < events.length - 1 && <span className="sr-only">Earlier lifecycle event</span>}
      </li>)}
    </ol> : <p className="mt-4 rounded-xl border border-dashed border-border bg-white px-4 py-3 text-sm text-muted">No structured lifecycle events have been recorded.</p>}

    {canManage && <div className="mt-5 grid gap-3 border-t border-border pt-5 lg:grid-cols-2">
      <details className="group rounded-xl border border-border bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest"><span>Record lifecycle event</span><span className="text-xs font-medium text-muted">Open form</span></summary>
        <form action={createFormAction} onSubmit={(event) => confirmSubmit(event, "record")} className="space-y-3 border-t border-border p-4">
          <input type="hidden" name="animalId" value={animalId} />
          <TypeSelect testId="create-event-type" options={creationEventTypes} value={selectedCreateType} onChange={setCreateType} />
          <Field label="Effective event date" name="eventDate" type="date" required defaultValue={defaultDate} />
          <EventSpecificFields type={selectedCreateType} />
          <label className="block text-xs font-semibold text-forest-dark">Notes (optional)<textarea name="notes" className={inputClass} rows={2} maxLength={2000} /></label>
          <ActionFeedback state={createState} />
          <button type="submit" disabled={createPending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{createPending ? "Saving event…" : "Save lifecycle event"}</button>
        </form>
      </details>
      {latest ? <details className="group rounded-xl border border-border bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest"><span>Correct latest event</span><span className="text-xs font-medium text-muted">OWNER only</span></summary>
        <form action={correctFormAction} onSubmit={(event) => confirmSubmit(event, "correct")} className="space-y-3 border-t border-border p-4">
          <input type="hidden" name="eventId" value={latest.id} />
          <p className="text-xs leading-5 text-muted">The current event will be preserved. A new corrected version and status history entry will be added.</p>
          <TypeSelect testId="correct-event-type" value={correctionType} onChange={changeCorrectionType} />
          <Field label="Effective event date" name="eventDate" type="date" required defaultValue={dateOnly(latest.eventDate)} />
          <EventSpecificFields key={correctionType} type={correctionType} event={correctionType === latest.eventType ? latest : undefined} />
          <label className="block text-xs font-semibold text-forest-dark">Correction reason<textarea name="correctionReason" className={inputClass} required rows={2} maxLength={1000} /></label>
          <label className="block text-xs font-semibold text-forest-dark">Notes (optional)<textarea name="notes" className={inputClass} rows={2} maxLength={2000} defaultValue={latest.notes ?? ""} /></label>
          <ActionFeedback state={correctState} />
          <button type="submit" disabled={correctPending} className="min-h-11 rounded-xl border border-forest px-4 text-sm font-semibold text-forest hover:bg-surface-muted disabled:cursor-wait disabled:opacity-60">{correctPending ? "Saving correction…" : "Save correction"}</button>
        </form>
      </details> : <p className="rounded-xl border border-dashed border-border bg-white p-4 text-sm leading-5 text-muted">Record a lifecycle event before a correction can be made.</p>}
    </div>}
    {!canManage && <p className="mt-4 text-xs text-muted">Lifecycle history is read-only for your farm role.</p>}
  </section>;
}
