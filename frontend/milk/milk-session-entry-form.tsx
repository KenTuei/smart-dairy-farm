"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createMilkProduction, type MilkActionState } from "@/backend/milk/actions";

const initialState: MilkActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-sage-light";

export function MilkSessionEntryForm({
  animalId,
  animalCode,
  productionDate,
  session,
}: {
  animalId: string;
  animalCode: string;
  productionDate: string;
  session: "MORNING" | "EVENING";
}) {
  const [state, formAction, pending] = useActionState(createMilkProduction, initialState);
  const router = useRouter();
  const label = session === "MORNING" ? "Morning" : "Evening";

  useEffect(() => {
    if (state.success) router.refresh();
  }, [router, state.success]);

  return (
    <form action={formAction} className="rounded-xl border border-dashed border-sage/50 bg-[#fbfcf9] p-4">
      <input type="hidden" name="animalId" value={animalId} />
      <input type="hidden" name="productionDate" value={productionDate} />
      <input type="hidden" name="session" value={session} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-forest-dark">{label} milking</h4>
        <span className="rounded-full bg-[#f2f0e6] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#716846]">Not recorded</span>
      </div>
      <label className="mt-3 block text-xs font-medium text-foreground" htmlFor={`${animalId}-${session}-quantity`}>
        Litres for {animalCode}
        <div className="relative mt-1.5">
          <input
            id={`${animalId}-${session}-quantity`}
            className={`${inputClass} pr-12`}
            name="quantityLitres"
            type="number"
            min="0"
            max="9999.99"
            step="0.01"
            inputMode="decimal"
            required
            aria-describedby={`${animalId}-${session}-hint`}
            placeholder="e.g. 8.50"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted">L</span>
        </div>
      </label>
      <p id={`${animalId}-${session}-hint`} className="mt-1 text-[11px] leading-4 text-muted">Enter 0 if milking occurred and the measured yield was zero.</p>
      {state.fieldErrors && Object.values(state.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-700">{message}</p>)}
      {state.message && <p role={state.success ? "status" : "alert"} className={`mt-3 rounded-lg px-3 py-2 text-xs leading-5 ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{state.message}</p>}
      <button type="submit" disabled={pending} className="mt-3 min-h-10 w-full rounded-lg bg-forest px-4 text-xs font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60 sm:w-auto">
        {pending ? "Saving entry…" : state.success ? "Recorded" : `Record ${label.toLowerCase()} milk`}
      </button>
    </form>
  );
}
