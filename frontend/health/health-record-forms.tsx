"use client";

import { useActionState, useEffect, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  createAnimalHealthEpisode,
  createHealthFollowUp,
  createHealthTreatment,
  createPreventiveCareRecord,
  createTreatmentAdministration,
  createVeterinaryVisit,
  type HealthActionState,
} from "@/backend/health/actions";

type HealthFormAction = (previous: HealthActionState, formData: FormData) => Promise<HealthActionState>;
type AnimalOption = { id: string; animalCode: string; name: string | null; status: string };
type EpisodeOption = { id: string; observedAt: Date; symptoms: string; status: string };
type TreatmentOption = { id: string; startDate: Date; treatmentName: string };

const initialState: HealthActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-sage-light";

function RecordForm({ title, description, action, animalId, children }: { title: string; description: string; action: HealthFormAction; animalId: string; children: ReactNode }) {
  const [state, formAction, pending] = useActionState(action, initialState);
  const router = useRouter();
  useEffect(() => { if (state.success) router.refresh(); }, [router, state.success]);

  function normalizeNairobiTimes(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    for (const select of form.querySelectorAll<HTMLSelectElement>("[data-omit-empty]")) {
      if (!select.value) select.disabled = true;
    }
    for (const input of form.querySelectorAll<HTMLInputElement>("[data-nairobi-field]")) {
      const name = input.dataset.nairobiField;
      const hidden = name ? form.elements.namedItem(name) : null;
      if (hidden instanceof HTMLInputElement) hidden.value = input.value ? `${input.value}:00+03:00` : "";
    }
  }

  return (
    <details className="group rounded-2xl border border-border bg-white shadow-sm">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-forest-dark focus-visible:outline-2 focus-visible:outline-forest sm:px-5">
        <span>{title}</span><span className="text-xs font-medium text-muted group-open:hidden">Open form</span><span className="hidden text-xs font-medium text-muted group-open:inline">Close form</span>
      </summary>
      <form action={formAction} onSubmit={normalizeNairobiTimes} className="border-t border-border p-4 sm:p-5">
        <input type="hidden" name="animalId" value={animalId} />
        <p className="mb-4 text-sm leading-5 text-muted">{description}</p>
        {children}
        {state.fieldErrors && <ul className="mt-3 space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{message}</li>))}</ul>}
        {state.message && <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-xl px-3.5 py-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
        <button type="submit" disabled={pending} className="mt-4 min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Saving record…" : "Save record"}</button>
      </form>
    </details>
  );
}

function Field({ label, name, type = "text", required = false, placeholder, maxLength, step, min, options, omitEmpty }: {
  label: string; name: string; type?: string; required?: boolean; placeholder?: string; maxLength?: number; step?: string; min?: string; omitEmpty?: boolean;
  options?: { value: string; label: string }[];
}) {
  return <label className="block text-xs font-semibold text-forest-dark">{label}
    {options ? <select name={name} data-omit-empty={omitEmpty ? "true" : undefined} required={required} defaultValue="" className={inputClass}><option value="" disabled={required}>Choose…</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      : <input name={type === "datetime-local" ? undefined : name} data-nairobi-field={type === "datetime-local" ? name : undefined} type={type} required={required} placeholder={placeholder} maxLength={maxLength} step={step} min={min} className={inputClass} />}
    {type === "datetime-local" && <input type="hidden" name={name} />}
  </label>;
}

function EpisodeOptions({ episodes, fieldName = "healthEpisodeId", optional = false }: { episodes: EpisodeOption[]; fieldName?: string; optional?: boolean }) {
  return <Field label={optional ? "Link to health episode (optional)" : "Health episode"} name={fieldName} required={!optional} options={[
    { value: "", label: optional ? "No episode link" : "Choose episode…" },
    ...episodes.map((episode) => ({ value: episode.id, label: `${episode.status} · ${episode.symptoms.slice(0, 75)}` })),
  ]} omitEmpty={optional} />;
}

export function HealthRecordForms({ animal, episodes, treatments }: { animal: AnimalOption | null; episodes: EpisodeOption[]; treatments: TreatmentOption[] }) {
  if (!animal) return <section className="rounded-2xl border border-dashed border-sage/50 bg-white p-5 text-sm leading-6 text-muted">Search for an animal and select it above to open the health record forms. Parent selectors will show only records linked to that animal.</section>;
  return <section aria-labelledby="record-entry-title" className="mt-7">
    <div className="mb-3"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Record entry</p><h2 id="record-entry-title" className="mt-1 text-lg font-semibold text-forest-dark">Health records for {animal.animalCode}</h2><p className="mt-1 text-sm text-muted">Use the panels as needed. Existing records can be linked to this animal.</p></div>
    <div className="space-y-2.5">
      <RecordForm title="Illness or health episode" description="Record what was observed. A new episode starts as OPEN unless another status is selected." action={createAnimalHealthEpisode} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Observed date and time (Africa/Nairobi)" name="observedAt" type="datetime-local" required /><Field label="Severity (optional)" name="severity" omitEmpty options={[{ value: "MILD", label: "Mild" }, { value: "MODERATE", label: "Moderate" }, { value: "SEVERE", label: "Severe" }, { value: "CRITICAL", label: "Critical" }]} /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Symptoms<textarea name="symptoms" required maxLength={4000} rows={3} className={inputClass} /></label>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Observations (optional)<textarea name="observations" maxLength={4000} rows={2} className={inputClass} /></label>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Status (optional)<select name="status" data-omit-empty="true" defaultValue="" className={inputClass}><option value="">Use OPEN</option>{["OPEN", "MONITORING", "RECOVERED", "CLOSED"].map((value) => <option key={value}>{value}</option>)}</select></label>
      </RecordForm>
      <RecordForm title="Veterinary visit" description="Enter findings or diagnosis provided by the veterinary provider." action={createVeterinaryVisit} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Visit date and time (Africa/Nairobi)" name="visitedAt" type="datetime-local" required /><EpisodeOptions episodes={episodes} optional />
          <Field label="Provider name" name="providerName" maxLength={200} /><Field label="Clinic name" name="clinicName" maxLength={200} /><Field label="Provider contact" name="providerContact" maxLength={200} /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Findings<textarea name="findings" required maxLength={6000} rows={3} className={inputClass} /></label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold text-forest-dark">Diagnosis (optional)<textarea name="diagnosis" maxLength={4000} rows={2} className={inputClass} /></label><label className="block text-xs font-semibold text-forest-dark">Recommendations (optional)<textarea name="recommendations" maxLength={6000} rows={2} className={inputClass} /></label></div>
      </RecordForm>
      <RecordForm title="Treatment plan" description="Record treatment instructions and medication details where provided." action={createHealthTreatment} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Treatment name" name="treatmentName" required maxLength={200} /><EpisodeOptions episodes={episodes} optional /><Field label="Medication name" name="medicationName" maxLength={200} /><Field label="Dosage" name="dosage" maxLength={120} /><Field label="Route" name="route" maxLength={100} /><Field label="Frequency" name="frequency" maxLength={160} /><Field label="Start date" name="startDate" type="date" required /><Field label="End date (optional)" name="endDate" type="date" /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Instructions (optional)<textarea name="instructions" maxLength={4000} rows={2} className={inputClass} /></label>
      </RecordForm>
      <RecordForm title="Treatment administration" description="Record an administered dose against an active treatment for this animal." action={createTreatmentAdministration} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Treatment" name="treatmentId" required options={treatments.map((item) => ({ value: item.id, label: `${item.treatmentName} · ${new Date(item.startDate).toLocaleDateString("en-KE", { timeZone: "UTC" })}` }))} /><Field label="Administered date and time (Africa/Nairobi)" name="administeredAt" type="datetime-local" required /><Field label="Dose (optional)" name="dose" maxLength={120} /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Notes (optional)<textarea name="notes" maxLength={2000} rows={2} className={inputClass} /></label>
      </RecordForm>
      <RecordForm title="Preventive care" description="Record a vaccination, deworming or other preventive care activity." action={createPreventiveCareRecord} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Care type" name="careType" required options={[{ value: "VACCINATION", label: "Vaccination" }, { value: "DEWORMING", label: "Deworming" }, { value: "TICK_CONTROL", label: "Tick control" }, { value: "PARASITE_CONTROL", label: "Parasite control" }, { value: "OTHER", label: "Other" }]} /><Field label="Administered date and time (Africa/Nairobi)" name="administeredAt" type="datetime-local" required /><Field label="Product name" name="productName" maxLength={200} /><Field label="Product batch" name="productBatch" maxLength={120} /><Field label="Next due date and time (optional)" name="nextDueAt" type="datetime-local" /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Notes (optional)<textarea name="notes" maxLength={3000} rows={2} className={inputClass} /></label>
      </RecordForm>
      <RecordForm title="Health follow-up" description="Schedule a follow-up or record its completed outcome." action={createHealthFollowUp} animalId={animal.id}>
        <div className="grid gap-3 sm:grid-cols-2"><EpisodeOptions episodes={episodes} /><Field label="Scheduled date and time (Africa/Nairobi)" name="scheduledAt" type="datetime-local" required /><Field label="Completed date and time (optional)" name="completedAt" type="datetime-local" /><Field label="Outcome (optional)" name="outcome" options={[{ value: "IMPROVING", label: "Improving" }, { value: "NO_CHANGE", label: "No change" }, { value: "WORSENED", label: "Worsened" }, { value: "RECOVERED", label: "Recovered" }, { value: "OTHER", label: "Other" }]} /></div>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Observations (optional)<textarea name="observations" maxLength={4000} rows={2} className={inputClass} /></label>
      </RecordForm>
    </div>
  </section>;
}
