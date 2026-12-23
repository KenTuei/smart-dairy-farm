"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createFeedingRecord, type FeedingActionState } from "@/backend/feeding/actions";

const initialState: FeedingActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-sage-light";

export function FeedingRecordForm({
  animals,
  feedingDate,
  feedingTime,
}: {
  animals: { id: string; animalCode: string; name: string | null }[];
  feedingDate: string;
  feedingTime: string;
}) {
  const [state, formAction, pending] = useActionState(createFeedingRecord, initialState);
  const router = useRouter();

  useEffect(() => {
    if (state.success) router.refresh();
  }, [router, state.success]);

  return (
    <form action={formAction} className="rounded-2xl border border-sage/40 bg-white p-5 shadow-sm sm:p-6">
      <input type="hidden" name="feedingDate" value={feedingDate} />
      <h2 className="text-lg font-semibold text-forest-dark">Record a feeding</h2>
      <p className="mt-1 text-sm text-muted">Each entry is recorded for one animal.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs font-medium text-foreground">Animal
          <select className={inputClass} name="animalId" required defaultValue="">
            <option value="" disabled>Select an active animal</option>
            {animals.map((animal) => <option key={animal.id} value={animal.id}>{animal.animalCode}{animal.name ? ` · ${animal.name}` : ""}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-foreground">Feed or ration
          <input className={inputClass} name="feedName" type="text" maxLength={120} required placeholder="e.g. Napier grass" />
        </label>
        <label className="text-xs font-medium text-foreground">Quantity
          <input className={inputClass} name="quantity" type="number" min="0.001" max="999999999.999" step="0.001" inputMode="decimal" required placeholder="e.g. 12.5" />
        </label>
        <label className="text-xs font-medium text-foreground">Unit
          <input className={inputClass} name="unit" type="text" maxLength={24} required placeholder="e.g. kg, bundles, litres" />
        </label>
        <label className="text-xs font-medium text-foreground">Feeding time (farm local time)
          <input className={inputClass} name="feedingTime" type="time" required defaultValue={feedingTime} />
        </label>
        <label className="text-xs font-medium text-foreground sm:col-span-2 lg:col-span-3">Notes <span className="font-normal text-muted">(optional)</span>
          <textarea className={`${inputClass} min-h-20 resize-y`} name="notes" maxLength={500} rows={2} placeholder="Optional details about this feeding" />
        </label>
      </div>
      {state.fieldErrors && Object.values(state.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-700">{message}</p>)}
      {state.message && <p role={state.success ? "status" : "alert"} className={`mt-4 rounded-lg px-3 py-2 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending || animals.length === 0} className="mt-4 min-h-11 rounded-lg bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-60">
        {pending ? "Saving record…" : "Save feeding record"}
      </button>
    </form>
  );
}
