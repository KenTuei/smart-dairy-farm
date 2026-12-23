"use client";

import { useActionState } from "react";
import {
  createExternalSire,
  deactivateExternalSire,
  reactivateExternalSire,
  type BreedingActionState,
} from "@/backend/animals/breeding-actions";

type ExternalSire = {
  id: string;
  name: string;
  sireType: "NATURAL_BULL" | "AI_SEMEN" | "BOTH";
  externalCode: string | null;
  breedName: string | null;
  notes: string | null;
  isActive: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
};

const initialState: BreedingActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";

function Message({ state }: { state: BreedingActionState }) {
  if (!state.message) return null;
  return <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-xl px-3.5 py-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>;
}

function sireTypeLabel(type: ExternalSire["sireType"]) {
  return type === "AI_SEMEN" ? "AI semen" : type === "NATURAL_BULL" ? "Natural mating bull" : "AI semen and natural mating";
}

function DeactivateExternalSireForm({ sireId }: { sireId: string }) {
  const [state, action, pending] = useActionState(deactivateExternalSire, initialState);
  return <form action={action} className="flex flex-col items-start gap-2 sm:items-end">
    <input type="hidden" name="sireId" value={sireId} />
    <button type="submit" disabled={pending} className="min-h-10 rounded-lg border border-amber-200 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:cursor-wait disabled:opacity-60">{pending ? "Saving…" : "Deactivate"}</button>
    <Message state={state} />
  </form>;
}

function ReactivateExternalSireForm({ sireId }: { sireId: string }) {
  const [state, action, pending] = useActionState(reactivateExternalSire, initialState);
  return <form action={action} className="flex flex-col items-start gap-2 sm:items-end">
    <input type="hidden" name="sireId" value={sireId} />
    <button type="submit" disabled={pending} className="min-h-10 rounded-lg border border-sage px-3 text-xs font-semibold text-forest-dark hover:bg-sage-light disabled:cursor-wait disabled:opacity-60">{pending ? "Saving…" : "Reactivate"}</button>
    <Message state={state} />
  </form>;
}

export function ExternalSireManagement({ externalSires, farmName }: { externalSires: ExternalSire[]; farmName: string }) {
  const [state, action, pending] = useActionState(createExternalSire, initialState);

  return <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
    <header className="rounded-3xl bg-forest-dark p-5 text-white shadow-sm sm:p-7">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#d4e1d1]">{farmName} · Owner tools</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">External sire catalogue</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">Register natural-mating bulls and AI semen sources here. Active sires are available when recording breeding services; deactivation keeps existing breeding history intact.</p>
    </header>

    <form action={action} className="mt-5 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold text-forest-dark">Add an external sire</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-forest-dark">Sire or semen source name
          <input name="name" required maxLength={200} className={inputClass} />
        </label>
        <label className="block text-xs font-semibold text-forest-dark">Source type
          <select name="sireType" required defaultValue="AI_SEMEN" className={inputClass}>
            <option value="NATURAL_BULL">Natural-mating bull</option>
            <option value="AI_SEMEN">AI semen source</option>
            <option value="BOTH">Both natural mating and AI semen</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-forest-dark">External code (optional)
          <input name="externalCode" maxLength={100} className={inputClass} />
        </label>
        <label className="block text-xs font-semibold text-forest-dark">Breed (optional)
          <input name="breedName" maxLength={100} className={inputClass} />
        </label>
      </div>
      <label className="mt-3 block text-xs font-semibold text-forest-dark">Notes (optional)
        <textarea name="notes" maxLength={2000} rows={2} className={inputClass} />
      </label>
      {state.fieldErrors && <ul className="mt-3 space-y-1 text-xs text-red-700">{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}>{field}: {message}</li>))}</ul>}
      <Message state={state} />
      <button type="submit" disabled={pending} className="mt-4 min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Adding sire…" : "Add external sire"}</button>
    </form>

    <section className="mt-6 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5" aria-labelledby="external-sires-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Farm catalogue</p><h2 id="external-sires-title" className="mt-1 text-lg font-semibold text-forest-dark">Registered external sires</h2></div>
        <span className="text-xs text-muted">{externalSires.length} total</span>
      </div>
      {externalSires.length ? <ul className="mt-4 divide-y divide-border">
        {externalSires.map((sire) => <li key={sire.id} className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-foreground">{sire.name}</p>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${sire.isActive ? "bg-sage-light text-forest-dark" : "bg-surface-muted text-muted"}`}>{sire.isActive ? "Active" : "Inactive"}</span>
            </div>
            <p className="mt-1 text-xs text-muted">{sireTypeLabel(sire.sireType)}{sire.externalCode ? ` · Code: ${sire.externalCode}` : ""}{sire.breedName ? ` · Breed: ${sire.breedName}` : ""}</p>
            {sire.notes && <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-muted">{sire.notes}</p>}
          </div>
          {sire.isActive ? <DeactivateExternalSireForm sireId={sire.id} /> : <ReactivateExternalSireForm sireId={sire.id} />}
        </li>)}
      </ul> : <p className="mt-4 rounded-xl border border-dashed border-sage/50 p-5 text-sm text-muted">No external sires are registered yet.</p>}
    </section>
  </main>;
}
