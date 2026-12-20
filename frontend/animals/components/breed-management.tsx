"use client";

import { useActionState } from "react";
import { addBreed, addStandardDairyBreeds, deactivateBreed, reactivateBreed, type BreedActionState } from "@/backend/animals/breed-actions";
import { standardDairyBreedNames } from "@/backend/animals/animal-registration-schema";

type Breed = { id: string; name: string; isActive: boolean; createdAt: Date };
const initialState: BreedActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";

function Message({ state }: { state: BreedActionState }) {
  if (!state.message) return null;
  return <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-lg px-3 py-2 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>;
}

function DeactivateBreedForm({ breed }: { breed: Breed }) {
  const [state, action, pending] = useActionState(deactivateBreed, initialState);
  return <form action={action}>
    <input type="hidden" name="breedId" value={breed.id} />
    <button type="submit" disabled={pending || !breed.isActive} className="min-h-10 rounded-lg border border-amber-200 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">{pending ? "Saving…" : "Deactivate"}</button>
    <Message state={state} />
  </form>;
}

function ReactivateBreedForm({ breed }: { breed: Breed }) {
  const [state, action, pending] = useActionState(reactivateBreed, initialState);
  return <form action={action}>
    <input type="hidden" name="breedId" value={breed.id} />
    <button type="submit" disabled={pending || breed.isActive} className="min-h-10 rounded-lg border border-sage px-3 text-xs font-semibold text-forest-dark hover:bg-sage-light disabled:cursor-not-allowed disabled:opacity-50">{pending ? "Saving…" : "Reactivate"}</button>
    <Message state={state} />
  </form>;
}

export function BreedManagement({ breeds, farmName }: { breeds: Breed[]; farmName: string }) {
  const [addState, addAction, addPending] = useActionState(addBreed, initialState);
  const [standardState, standardAction, standardPending] = useActionState(addStandardDairyBreeds, initialState);

  return <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
    <header className="rounded-3xl bg-forest-dark p-5 text-white shadow-sm sm:p-7"><p className="text-xs font-semibold uppercase tracking-wide text-[#d4e1d1]">{farmName} · Owner tools</p><h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Breed catalogue</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">Active breeds appear in animal registration and bulk-import validation. Deactivation preserves existing animal history.</p></header>

    <section className="mt-5 grid gap-4 lg:grid-cols-2">
      <form action={addAction} className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
        <h2 className="font-semibold text-forest-dark">Add a breed</h2>
        <label className="mt-3 block text-xs font-semibold text-forest-dark">Breed name<input className={inputClass} name="name" minLength={2} maxLength={100} required /></label>
        {addState.fieldErrors?.name && <p className="mt-1 text-xs text-red-700">{addState.fieldErrors.name[0]}</p>}
        <Message state={addState} />
        <button type="submit" disabled={addPending} className="mt-4 min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:opacity-60">{addPending ? "Adding…" : "Add breed"}</button>
      </form>

      <form action={standardAction} className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
        <h2 className="font-semibold text-forest-dark">Standard dairy breeds</h2>
        <p className="mt-2 text-sm leading-6 text-muted">Add any missing catalogue names: {standardDairyBreedNames.join(", ")}.</p>
        <Message state={standardState} />
        <button type="submit" disabled={standardPending} className="mt-4 min-h-10 rounded-lg border border-border px-4 text-sm font-semibold text-forest-dark hover:bg-background disabled:opacity-60">{standardPending ? "Checking catalogue…" : "Add missing standard breeds"}</button>
      </form>
    </section>

    <section className="mt-6 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5" aria-labelledby="breed-list-title">
      <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Farm catalogue</p><h2 id="breed-list-title" className="mt-1 text-lg font-semibold text-forest-dark">Available breeds</h2></div><span className="text-xs text-muted">{breeds.length} total</span></div>
      {breeds.length ? <ul className="mt-4 divide-y divide-border">{breeds.map((breed) => <li key={breed.id} className="flex flex-col gap-3 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-medium text-foreground">{breed.name}</p><p className="mt-1 text-xs text-muted">{breed.isActive ? "Active · selectable for new animals and imports" : "Inactive · existing animal references retained"}</p></div><div className="flex flex-wrap gap-2">{breed.isActive ? <DeactivateBreedForm breed={breed} /> : <ReactivateBreedForm breed={breed} />}</div></li>)}</ul> : <p className="mt-4 rounded-xl border border-dashed border-sage/50 p-5 text-sm text-muted">No breeds are configured yet. Add the standard dairy breeds or create a farm-specific breed.</p>}
    </section>
  </main>;
}
