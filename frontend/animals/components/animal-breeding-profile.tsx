"use client";

import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AnimalSex, AnimalStatus, BreedingCycleStatus } from "@prisma/client";
import { createBreedingService, createCalvingRecord, createHeatRecord, createPregnancyCheck, type BreedingActionState } from "@/backend/animals/breeding-actions";

type HeatRecordView = {
  id: string;
  observedAt: Date;
  observations: string;
  notes: string | null;
  recordedBy: { fullName: string };
};

type BreedingServiceView = {
  id: string;
  serviceAt: Date;
  method: "NATURAL_MATING" | "AI";
  sireIdentityState: "KNOWN" | "UNKNOWN";
  semenBatch: string | null;
  providerName: string | null;
  technicianName: string | null;
  notes: string | null;
  farmBull: { id: string; animalCode: string; name: string | null } | null;
  externalSire: { id: string; name: string; externalCode: string | null; sireType: string } | null;
  recordedBy: { fullName: string };
};

type PregnancyCheckView = {
  id: string;
  checkedAt: Date;
  outcome: "PREGNANT" | "NOT_PREGNANT" | "INCONCLUSIVE";
  method: "RECTAL_PALPATION" | "ULTRASOUND" | "OTHER" | null;
  estimatedCalvingDate: Date | null;
  estimatedFromServiceId: string | null;
  examinerName: string | null;
  notes: string | null;
  recordedBy: { fullName: string };
};

type CalfBirthView = {
  id: string;
  birthOrder: number;
  sex: "FEMALE" | "MALE" | null;
  outcome: "LIVE" | "STILLBORN" | "DIED_AFTER_BIRTH" | "UNKNOWN";
  notes: string | null;
  sireService: {
    id: string;
    serviceAt: Date;
    method: "NATURAL_MATING" | "AI";
    farmBull: { animalCode: string; name: string | null } | null;
    externalSire: { name: string } | null;
  } | null;
  registeredAnimal: { id: string; animalCode: string; name: string | null } | null;
};

type CalvingRecordView = {
  id: string;
  pregnancyCheckId: string | null;
  calvedAt: Date;
  outcome: "NORMAL" | "ASSISTED" | "DYSTOCIA" | "ABORTION" | "OTHER";
  notes: string | null;
  recordedBy: { fullName: string };
  calves: CalfBirthView[];
};

type BreedingCycleView = {
  id: string;
  startedOn: Date;
  status: BreedingCycleStatus;
  closedAt: Date | null;
  closureReason: string | null;
  heatRecords: HeatRecordView[];
  services: BreedingServiceView[];
  pregnancyChecks: PregnancyCheckView[];
  calvingRecord: CalvingRecordView | null;
};

type FarmBullOption = { id: string; animalCode: string; name: string | null };
type ExternalSireOption = { id: string; name: string; externalCode: string | null; sireType: string };

const initialState: BreedingActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";

function dateLabel(value: Date) {
  return new Date(value).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function dateTimeLabel(value: Date) {
  return new Date(value).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
}

function breedingServiceLabel(service: BreedingServiceView) {
  const sire = service.sireIdentityState === "UNKNOWN" ? "sire unknown"
    : service.farmBull ? service.farmBull.name || service.farmBull.animalCode
      : service.externalSire?.name || "sire unavailable";
  return `${dateTimeLabel(service.serviceAt)} · ${service.method === "AI" ? "AI" : "Natural mating"} · ${sire}`;
}

function statusLabel(status: BreedingCycleStatus) {
  return status === "OPEN" ? "Open cycle" : status === "PREGNANT" ? "Pregnant" : "Closed";
}

function pregnancyOutcomeLabel(outcome: PregnancyCheckView["outcome"]) {
  return outcome === "PREGNANT" ? "Pregnant" : outcome === "NOT_PREGNANT" ? "Not pregnant" : "Inconclusive";
}

function pregnancyMethodLabel(method: PregnancyCheckView["method"]) {
  return method === "RECTAL_PALPATION" ? "Rectal palpation"
    : method === "ULTRASOUND" ? "Ultrasound"
      : method === "OTHER" ? "Other method" : "Method not recorded";
}

function calvingOutcomeLabel(outcome: CalvingRecordView["outcome"]) {
  return outcome === "NORMAL" ? "Normal"
    : outcome === "ASSISTED" ? "Assisted"
      : outcome === "DYSTOCIA" ? "Difficult birth (dystocia)"
        : outcome === "ABORTION" ? "Abortion" : "Other";
}

function calfOutcomeLabel(outcome: CalfBirthView["outcome"]) {
  return outcome === "LIVE" ? "Live"
    : outcome === "STILLBORN" ? "Stillborn"
      : outcome === "DIED_AFTER_BIRTH" ? "Died after birth" : "Unknown";
}

type CalfDraft = {
  sex: "" | "FEMALE" | "MALE";
  outcome: CalfBirthView["outcome"];
  sireServiceId: string;
  notes: string;
};

const emptyCalf = (): CalfDraft => ({ sex: "", outcome: "UNKNOWN", sireServiceId: "", notes: "" });

function CalvingRecordForm({ animalId, cycle, defaultDateTime }: { animalId: string; cycle: BreedingCycleView; defaultDateTime: string }) {
  const [state, formAction, pending] = useActionState(createCalvingRecord, initialState);
  const [calves, setCalves] = useState<CalfDraft[]>([emptyCalf()]);
  const router = useRouter();
  const refreshedRecord = useRef<string | null>(null);

  useEffect(() => {
    if (state.success && state.recordId && refreshedRecord.current !== state.recordId) {
      refreshedRecord.current = state.recordId;
      router.refresh();
    }
  }, [router, state]);

  function normalizeCalvingForm(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const localInput = form.querySelector<HTMLInputElement>("[data-nairobi-field='calvedAt']");
    const calvedAtInput = form.elements.namedItem("calvedAt");
    const calvesInput = form.elements.namedItem("calves");
    if (calvedAtInput instanceof HTMLInputElement) calvedAtInput.value = localInput?.value ? `${localInput.value}:00+03:00` : "";
    if (calvesInput instanceof HTMLInputElement) calvesInput.value = JSON.stringify(calves);
  }

  return <details className="mt-4 rounded-xl border border-border bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest">
      <span>Record calving</span><span className="text-xs font-medium text-muted">Open form</span>
    </summary>
    <form action={formAction} onSubmit={normalizeCalvingForm} className="space-y-3 border-t border-border p-4">
      <input type="hidden" name="animalId" value={animalId} />
      <input type="hidden" name="breedingCycleId" value={cycle.id} />
      <input type="hidden" name="calvedAt" />
      <input type="hidden" name="calves" defaultValue="[]" />
      <label className="block text-xs font-semibold text-forest-dark">Calving date and time (Africa/Nairobi)
        <input type="datetime-local" data-nairobi-field="calvedAt" required defaultValue={defaultDateTime} className={inputClass} />
      </label>
      <label className="block text-xs font-semibold text-forest-dark">Calving outcome
        <select name="outcome" required defaultValue="NORMAL" className={inputClass}>
          <option value="NORMAL">Normal</option>
          <option value="ASSISTED">Assisted</option>
          <option value="DYSTOCIA">Difficult birth (dystocia)</option>
          <option value="ABORTION">Abortion</option>
          <option value="OTHER">Other</option>
        </select>
      </label>
      <label className="block text-xs font-semibold text-forest-dark">Notes (optional)
        <textarea name="notes" maxLength={2000} rows={2} className={inputClass} />
      </label>
      <div className="rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h4 className="text-sm font-semibold text-forest-dark">Calves</h4><p className="text-xs text-muted">Record each calf separately. Remove all rows if no calf was born.</p></div>
          <button type="button" disabled={calves.length >= 10} onClick={() => setCalves((current) => [...current, emptyCalf()])} className="min-h-9 rounded-lg border border-sage px-3 text-xs font-semibold text-forest-dark hover:bg-sage-light disabled:opacity-50">Add calf</button>
        </div>
        <div className="mt-3 space-y-3">
          {calves.map((calf, index) => <div key={index} role="group" aria-labelledby={`calf-heading-${index}`} className="rounded-lg bg-surface-muted p-3">
            <div className="flex items-center justify-between gap-2">
              <h5 id={`calf-heading-${index}`} className="text-xs font-semibold text-forest-dark">Calf {index + 1}</h5>
              <button type="button" onClick={() => setCalves((current) => current.filter((_, calfIndex) => calfIndex !== index))} className="text-xs font-semibold text-red-700 hover:underline">Remove</button>
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-forest-dark">Sex (optional)
                <select value={calf.sex} onChange={(event) => setCalves((current) => current.map((item, calfIndex) => calfIndex === index ? { ...item, sex: event.target.value as CalfDraft["sex"] } : item))} className={inputClass}>
                  <option value="">Unknown</option><option value="FEMALE">Female</option><option value="MALE">Male</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-forest-dark">Birth outcome
                <select value={calf.outcome} onChange={(event) => setCalves((current) => current.map((item, calfIndex) => calfIndex === index ? { ...item, outcome: event.target.value as CalfBirthView["outcome"] } : item))} className={inputClass}>
                  <option value="UNKNOWN">Unknown</option><option value="LIVE">Live</option><option value="STILLBORN">Stillborn</option><option value="DIED_AFTER_BIRTH">Died after birth</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-forest-dark sm:col-span-2">Sire service (optional)
                <select value={calf.sireServiceId} onChange={(event) => setCalves((current) => current.map((item, calfIndex) => calfIndex === index ? { ...item, sireServiceId: event.target.value } : item))} className={inputClass}>
                  <option value="">Unknown or not recorded</option>
                  {cycle.services.map((service) => <option key={service.id} value={service.id}>{breedingServiceLabel(service)}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-forest-dark sm:col-span-2">Calf notes (optional)
                <input value={calf.notes} onChange={(event) => setCalves((current) => current.map((item, calfIndex) => calfIndex === index ? { ...item, notes: event.target.value } : item))} maxLength={2000} className={inputClass} />
              </label>
            </div>
          </div>)}
          {!calves.length && <p className="rounded-lg bg-surface-muted p-3 text-xs text-muted">No individual calf records will be added.</p>}
        </div>
      </div>
      {state.fieldErrors && <ul className="space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
      {state.message && <p role={state.success ? "status" : "alert"} className={`rounded-xl px-3.5 py-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Saving calving…" : "Save calving record"}</button>
    </form>
  </details>;
}

function PregnancyCheckForm({ animalId, cycle, defaultDateTime }: { animalId: string; cycle: BreedingCycleView; defaultDateTime: string }) {
  const [state, formAction, pending] = useActionState(createPregnancyCheck, initialState);
  const [outcome, setOutcome] = useState<PregnancyCheckView["outcome"]>("PREGNANT");
  const router = useRouter();
  const refreshedRecord = useRef<string | null>(null);

  useEffect(() => {
    if (state.success && state.recordId && refreshedRecord.current !== state.recordId) {
      refreshedRecord.current = state.recordId;
      router.refresh();
    }
  }, [router, state]);

  function normalizeCheckTime(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const localInput = form.querySelector<HTMLInputElement>("[data-nairobi-field='checkedAt']");
    const hiddenInput = form.elements.namedItem("checkedAt");
    if (hiddenInput instanceof HTMLInputElement) hiddenInput.value = localInput?.value ? `${localInput.value}:00+03:00` : "";
  }

  return <details className="mt-4 rounded-xl border border-border bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest">
      <span>Record pregnancy check</span><span className="text-xs font-medium text-muted">Open form</span>
    </summary>
    <form action={formAction} onSubmit={normalizeCheckTime} className="space-y-3 border-t border-border p-4">
      <input type="hidden" name="animalId" value={animalId} />
      <input type="hidden" name="breedingCycleId" value={cycle.id} />
      <label className="block text-xs font-semibold text-forest-dark">Check date and time (Africa/Nairobi)
        <input type="datetime-local" data-nairobi-field="checkedAt" required defaultValue={defaultDateTime} className={inputClass} />
        <input type="hidden" name="checkedAt" />
      </label>
      <label className="block text-xs font-semibold text-forest-dark">Result
        <select name="outcome" value={outcome} onChange={(event) => setOutcome(event.target.value as PregnancyCheckView["outcome"])} className={inputClass}>
          <option value="PREGNANT">Pregnant</option>
          <option value="NOT_PREGNANT">Not pregnant</option>
          <option value="INCONCLUSIVE">Inconclusive</option>
        </select>
      </label>
      <label className="block text-xs font-semibold text-forest-dark">Check method (optional)
        <select name="method" defaultValue="" className={inputClass}>
          <option value="">Not recorded</option>
          <option value="RECTAL_PALPATION">Rectal palpation</option>
          <option value="ULTRASOUND">Ultrasound</option>
          <option value="OTHER">Other</option>
        </select>
      </label>
      {outcome === "PREGNANT" && <>
        <label className="block text-xs font-semibold text-forest-dark">Estimate from breeding service (optional)
          <select name="estimatedFromServiceId" defaultValue="" className={inputClass}>
            <option value="">No service selected</option>
            {cycle.services.map((service) => <option key={service.id} value={service.id}>{breedingServiceLabel(service)}</option>)}
          </select>
        </label>
        <p className="-mt-2 text-xs leading-5 text-muted">Selecting a service estimates calving 283 days after that service. Or enter a manual estimate below, but not both.</p>
        <label className="block text-xs font-semibold text-forest-dark">Manual estimated calving date (optional)
          <input type="date" name="estimatedCalvingDate" className={inputClass} />
        </label>
      </>}
      <label className="block text-xs font-semibold text-forest-dark">Examiner (optional)
        <input name="examinerName" maxLength={200} className={inputClass} />
      </label>
      <label className="block text-xs font-semibold text-forest-dark">Notes (optional)
        <textarea name="notes" maxLength={2000} rows={2} className={inputClass} />
      </label>
      {state.fieldErrors && <ul className="space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
      {state.message && <p role={state.success ? "status" : "alert"} className={`rounded-xl px-3.5 py-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Saving check…" : "Save pregnancy check"}</button>
    </form>
  </details>;
}

export function AnimalBreedingProfile({
  animalId,
  animalCode,
  sex,
  animalStatus,
  defaultDateTime,
  cycles,
  farmBulls,
  externalSires,
  canRecordHeat,
  canRecordService,
  canRecordPregnancyCheck,
  canRecordCalving,
}: {
  animalId: string;
  animalCode: string;
  sex: AnimalSex;
  animalStatus: AnimalStatus;
  defaultDateTime: string;
  cycles: BreedingCycleView[];
  farmBulls: FarmBullOption[];
  externalSires: ExternalSireOption[];
  canRecordHeat: boolean;
  canRecordService: boolean;
  canRecordPregnancyCheck: boolean;
  canRecordCalving: boolean;
}) {
  const [heatState, heatFormAction, heatPending] = useActionState(createHeatRecord, initialState);
  const [serviceState, serviceFormAction, servicePending] = useActionState(createBreedingService, initialState);
  const router = useRouter();
  const refreshedRecord = useRef<string | null>(null);
  const pregnantCycle = cycles.some((cycle) => cycle.status === "PREGNANT");
  const openCycle = cycles.some((cycle) => cycle.status === "OPEN");
  const [serviceMethod, setServiceMethod] = useState<"NATURAL_MATING" | "AI">("AI");
  const [sireIdentityState, setSireIdentityState] = useState<"KNOWN" | "UNKNOWN">("KNOWN");
  const [sireSource, setSireSource] = useState<"FARM_BULL" | "EXTERNAL_SIRE">("EXTERNAL_SIRE");
  const compatibleExternalSires = externalSires.filter((sire) => serviceMethod === "AI"
    ? sire.sireType === "AI_SEMEN" || sire.sireType === "BOTH"
    : sire.sireType === "NATURAL_BULL" || sire.sireType === "BOTH");

  useEffect(() => {
    for (const state of [heatState, serviceState]) {
      if (state.success && state.recordId && refreshedRecord.current !== state.recordId) {
        refreshedRecord.current = state.recordId;
        router.refresh();
      }
    }
  }, [heatState, router, serviceState]);

  function normalizeNairobiTime(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const localInput = form.querySelector<HTMLInputElement>("[data-nairobi-field='observedAt']");
    const hiddenInput = form.elements.namedItem("observedAt");
    if (hiddenInput instanceof HTMLInputElement) hiddenInput.value = localInput?.value ? `${localInput.value}:00+03:00` : "";
  }

  function normalizeServiceTime(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const localInput = form.querySelector<HTMLInputElement>("[data-nairobi-field='serviceAt']");
    const hiddenInput = form.elements.namedItem("serviceAt");
    if (hiddenInput instanceof HTMLInputElement) hiddenInput.value = localInput?.value ? `${localInput.value}:00+03:00` : "";
  }

  function changeServiceMethod(value: "NATURAL_MATING" | "AI") {
    setServiceMethod(value);
    if (value === "AI") setSireSource("EXTERNAL_SIRE");
  }

  return <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Breeding</p>
      <h2 className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Breeding cycles and heat observations</h2>
    </div>

    {sex !== "FEMALE" ? <p className="mt-4 rounded-xl border border-dashed border-border bg-white px-4 py-3 text-sm text-muted">Heat observations and breeding cycles are recorded for female animals.</p> : <>
      {cycles.length ? <ol className="mt-5 space-y-3">
        {cycles.map((cycle) => <li key={cycle.id} className="rounded-xl border border-border bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-forest-dark">Cycle started {dateLabel(cycle.startedOn)}</h3>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cycle.status === "PREGNANT" ? "bg-[#f2f0e6] text-[#665b35]" : cycle.status === "OPEN" ? "bg-sage-light text-forest-dark" : "bg-surface-muted text-muted"}`}>{statusLabel(cycle.status)}</span>
          </div>
          {cycle.closureReason && <p className="mt-2 text-sm text-muted">Closure reason: {cycle.closureReason}</p>}
          {cycle.heatRecords.length ? <ul className="mt-3 space-y-2">
            {cycle.heatRecords.map((record) => <li key={record.id} className="rounded-lg bg-surface-muted p-3">
              <p className="text-xs font-semibold text-forest-dark">{dateTimeLabel(record.observedAt)} · recorded by {record.recordedBy.fullName || "Unknown user"}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-foreground">{record.observations}</p>
              {record.notes && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">Notes: {record.notes}</p>}
            </li>)}
          </ul> : <p className="mt-3 text-sm text-muted">No heat observations recorded in this cycle.</p>}
          {cycle.services.length > 0 && <div className="mt-4 border-t border-border pt-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Breeding services</h4>
            <ul className="mt-2 space-y-2">
              {cycle.services.map((service) => {
                const methodLabel = service.method === "AI" ? "Artificial insemination" : "Natural mating";
                const sireLabel = service.sireIdentityState === "UNKNOWN" ? "Sire unknown"
                  : service.farmBull ? `${service.farmBull.name || service.farmBull.animalCode} (${service.farmBull.animalCode})`
                    : service.externalSire?.name || "Sire unavailable";
                return <li key={service.id} className="rounded-lg bg-surface-muted p-3">
                  <p className="text-xs font-semibold text-forest-dark">{dateTimeLabel(service.serviceAt)} · {methodLabel} · {sireLabel}</p>
                  <p className="mt-1 text-xs text-muted">Recorded by {service.recordedBy.fullName || "Unknown user"}{service.providerName ? ` · Provider: ${service.providerName}` : ""}{service.technicianName ? ` · Technician: ${service.technicianName}` : ""}{service.semenBatch ? ` · Semen batch: ${service.semenBatch}` : ""}</p>
                  {service.notes && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">Notes: {service.notes}</p>}
                </li>;
              })}
            </ul>
          </div>}
          {cycle.pregnancyChecks.length > 0 && <div className="mt-4 border-t border-border pt-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Pregnancy checks</h4>
            <ul className="mt-2 space-y-2">
              {cycle.pregnancyChecks.map((check) => {
                const estimatedFrom = check.estimatedFromServiceId
                  ? cycle.services.find((service) => service.id === check.estimatedFromServiceId)
                  : null;
                return <li key={check.id} className="rounded-lg bg-surface-muted p-3">
                  <p className="text-xs font-semibold text-forest-dark">{dateTimeLabel(check.checkedAt)} · {pregnancyOutcomeLabel(check.outcome)} · {pregnancyMethodLabel(check.method)}</p>
                  <p className="mt-1 text-xs text-muted">Recorded by {check.recordedBy.fullName || "Unknown user"}{check.examinerName ? ` · Examiner: ${check.examinerName}` : ""}</p>
                  {check.estimatedCalvingDate && <p className="mt-1 text-xs text-muted">Estimated calving date: {dateLabel(check.estimatedCalvingDate)}{estimatedFrom ? ` (from ${dateTimeLabel(estimatedFrom.serviceAt)})` : ""}</p>}
                  {check.notes && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">Notes: {check.notes}</p>}
                </li>;
              })}
            </ul>
          </div>}
          {cycle.calvingRecord && <div className="mt-4 border-t border-border pt-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Calving record</h4>
            <p className="mt-2 text-xs font-semibold text-forest-dark">{dateTimeLabel(cycle.calvingRecord.calvedAt)} · {calvingOutcomeLabel(cycle.calvingRecord.outcome)}</p>
            <p className="mt-1 text-xs text-muted">Recorded by {cycle.calvingRecord.recordedBy.fullName || "Unknown user"}</p>
            {cycle.calvingRecord.notes && <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">Notes: {cycle.calvingRecord.notes}</p>}
            {cycle.calvingRecord.calves.length ? <ul className="mt-3 space-y-2">
              {cycle.calvingRecord.calves.map((calf) => {
                const sire = calf.sireService?.farmBull
                  ? calf.sireService.farmBull.name || calf.sireService.farmBull.animalCode
                  : calf.sireService?.externalSire?.name || null;
                return <li key={calf.id} className="rounded-lg bg-surface-muted p-3">
                  <p className="text-xs font-semibold text-forest-dark">Calf {calf.birthOrder} · {calf.sex === "FEMALE" ? "Female" : calf.sex === "MALE" ? "Male" : "Sex unknown"} · {calfOutcomeLabel(calf.outcome)}</p>
                  {calf.sireService && <p className="mt-1 text-xs text-muted">Sire: {sire || "Unknown"} · {calf.sireService.method === "AI" ? "AI" : "Natural mating"} · {dateTimeLabel(calf.sireService.serviceAt)}</p>}
                  {calf.notes && <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted">Notes: {calf.notes}</p>}
                  {calf.registeredAnimal && <Link href={`/animals/${calf.registeredAnimal.id}`} className="mt-2 inline-flex text-xs font-semibold text-forest underline">View registered calf · {calf.registeredAnimal.name || calf.registeredAnimal.animalCode}</Link>}
                </li>;
              })}
            </ul> : <p className="mt-2 text-xs text-muted">No individual calf records were added.</p>}
          </div>}
          {canRecordCalving && cycle.status === "PREGNANT" && !cycle.calvingRecord
            && <CalvingRecordForm animalId={animalId} cycle={cycle} defaultDateTime={defaultDateTime} />}
          {canRecordPregnancyCheck && (cycle.status === "OPEN" || cycle.status === "PREGNANT") && cycle.services.length > 0 && !cycle.calvingRecord
            && <PregnancyCheckForm animalId={animalId} cycle={cycle} defaultDateTime={defaultDateTime} />}
        </li>)}
      </ol> : <p className="mt-4 rounded-xl border border-dashed border-border bg-white px-4 py-3 text-sm text-muted">No breeding cycles have been recorded.</p>}

      {canRecordHeat ? <details className="mt-5 rounded-xl border border-border bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest">
          <span>Record heat observation</span><span className="text-xs font-medium text-muted">Open form</span>
        </summary>
        <form action={heatFormAction} onSubmit={normalizeNairobiTime} className="space-y-3 border-t border-border p-4">
          <input type="hidden" name="animalId" value={animalId} />
          <p className="text-xs leading-5 text-muted">If no breeding cycle is open, saving this observation will open one for {animalCode}.</p>
          <label className="block text-xs font-semibold text-forest-dark">Observed date and time (Africa/Nairobi)
            <input type="datetime-local" data-nairobi-field="observedAt" required defaultValue={defaultDateTime} className={inputClass} />
            <input type="hidden" name="observedAt" />
          </label>
          <label className="block text-xs font-semibold text-forest-dark">Observed heat signs
            <textarea name="observations" required maxLength={2000} rows={3} className={inputClass} />
          </label>
          <label className="block text-xs font-semibold text-forest-dark">Notes (optional)
            <textarea name="notes" maxLength={2000} rows={2} className={inputClass} />
          </label>
          {heatState.fieldErrors && <ul className="space-y-1 text-xs text-red-700">{Object.entries(heatState.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
          {heatState.message && <p role={heatState.success ? "status" : "alert"} className={`rounded-xl px-3.5 py-3 text-sm ${heatState.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{heatState.message}</p>}
          <button type="submit" disabled={heatPending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{heatPending ? "Saving observation…" : "Save heat observation"}</button>
        </form>
      </details> : <p className="mt-4 text-xs leading-5 text-muted">
        {pregnantCycle ? "A current pregnancy must be resolved before another heat observation can be recorded."
          : animalStatus !== "ACTIVE" ? "Breeding records can only be added for active animals."
            : "Breeding history is read-only for your farm role."}
      </p>}

      {canRecordService && <details className="mt-3 rounded-xl border border-border bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest">
          <span>Record breeding service</span><span className="text-xs font-medium text-muted">Open form</span>
        </summary>
        <form action={serviceFormAction} onSubmit={normalizeServiceTime} className="space-y-3 border-t border-border p-4">
          <input type="hidden" name="animalId" value={animalId} />
          <label className="block text-xs font-semibold text-forest-dark">Service date and time (Africa/Nairobi)
            <input type="datetime-local" data-nairobi-field="serviceAt" required defaultValue={defaultDateTime} className={inputClass} />
            <input type="hidden" name="serviceAt" />
          </label>
          <label className="block text-xs font-semibold text-forest-dark">Service method
            <select name="method" value={serviceMethod} onChange={(event) => changeServiceMethod(event.target.value as "NATURAL_MATING" | "AI")} className={inputClass}>
              <option value="AI">Artificial insemination (AI)</option>
              <option value="NATURAL_MATING">Natural mating</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-forest-dark">Sire identity
            <select name="sireIdentityState" value={sireIdentityState} onChange={(event) => setSireIdentityState(event.target.value as "KNOWN" | "UNKNOWN")} className={inputClass}>
              <option value="KNOWN">Known sire</option>
              <option value="UNKNOWN">Unknown sire</option>
            </select>
          </label>
          {sireIdentityState === "KNOWN" && <>
            {serviceMethod === "NATURAL_MATING" && <label className="block text-xs font-semibold text-forest-dark">Sire source
              <select value={sireSource} onChange={(event) => setSireSource(event.target.value as "FARM_BULL" | "EXTERNAL_SIRE")} className={inputClass}>
                <option value="FARM_BULL">Registered farm bull</option>
                <option value="EXTERNAL_SIRE">External sire</option>
              </select>
            </label>}
            {sireSource === "FARM_BULL" && serviceMethod === "NATURAL_MATING" ? <label className="block text-xs font-semibold text-forest-dark">Farm bull
              <select name="farmBullAnimalId" required defaultValue="" className={inputClass}>
                <option value="" disabled>Choose a registered bull…</option>
                {farmBulls.map((bull) => <option key={bull.id} value={bull.id}>{bull.name || bull.animalCode} ({bull.animalCode})</option>)}
              </select>
              {farmBulls.length === 0 && <span className="mt-1 block font-normal text-muted">No active male animals are registered as farm bulls.</span>}
            </label> : <label className="block text-xs font-semibold text-forest-dark">{serviceMethod === "AI" ? "AI semen sire" : "External natural sire"}
              <select name="externalSireId" required defaultValue="" className={inputClass}>
                <option value="" disabled>Choose an active external sire…</option>
                {compatibleExternalSires.map((sire) => <option key={sire.id} value={sire.id}>{sire.name}{sire.externalCode ? ` (${sire.externalCode})` : ""}</option>)}
              </select>
              {compatibleExternalSires.length === 0 && <span className="mt-1 block font-normal text-muted">No compatible active external sires are configured. Choose “Unknown sire” to record the service without a sire selection.</span>}
            </label>}
          </>}
          {serviceMethod === "AI" && <label className="block text-xs font-semibold text-forest-dark">Semen batch or reference (optional)
            <input name="semenBatch" maxLength={120} className={inputClass} />
          </label>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-forest-dark">Provider (optional)
              <input name="providerName" maxLength={200} className={inputClass} />
            </label>
            <label className="block text-xs font-semibold text-forest-dark">Technician (optional)
              <input name="technicianName" maxLength={200} className={inputClass} />
            </label>
          </div>
          <label className="block text-xs font-semibold text-forest-dark">Notes (optional)
            <textarea name="notes" maxLength={2000} rows={2} className={inputClass} />
          </label>
          {serviceState.fieldErrors && <ul className="space-y-1 text-xs text-red-700">{Object.entries(serviceState.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
          {serviceState.message && <p role={serviceState.success ? "status" : "alert"} className={`rounded-xl px-3.5 py-3 text-sm ${serviceState.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{serviceState.message}</p>}
          <button type="submit" disabled={servicePending} className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{servicePending ? "Saving service…" : "Save breeding service"}</button>
        </form>
      </details>}
      {!canRecordService && sex === "FEMALE" && <p className="mt-3 text-xs leading-5 text-muted">
        {pregnantCycle ? "A breeding service cannot be added to a cycle already marked pregnant."
          : !openCycle ? "Record a heat observation to open a breeding cycle before adding a service."
            : animalStatus !== "ACTIVE" ? "Breeding records can only be added for active animals."
              : "Breeding history is read-only for your farm role."}
      </p>}
    </>}
  </section>;
}
