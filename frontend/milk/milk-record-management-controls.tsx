"use client";

import { useActionState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { correctMilkProduction, softDeleteMilkProduction, type MilkActionState } from "@/backend/milk/actions";

const initialState: MilkActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-10 w-full rounded-lg border border-border bg-white px-3 text-sm text-foreground outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";

export function MilkRecordManagementControls({
  recordId,
  animalId,
  animalCode,
  productionDate,
  session,
  quantityLitres,
}: {
  recordId: string;
  animalId: string;
  animalCode: string;
  productionDate: string;
  session: "MORNING" | "EVENING";
  quantityLitres: number;
}) {
  const router = useRouter();
  const [correction, correctAction, correctionPending] = useActionState(correctMilkProduction, initialState);
  const [deletion, deleteAction, deletionPending] = useActionState(softDeleteMilkProduction, initialState);

  useEffect(() => {
    if (correction.success || deletion.success) router.refresh();
  }, [correction.success, deletion.success, router]);

  function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Soft-delete this milk entry? It will be retained for audit purposes, removed from daily totals, and this session can then be recorded again.")) {
      event.preventDefault();
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <details className="group">
        <summary className="min-h-10 cursor-pointer list-none rounded-lg px-1 py-2 text-xs font-semibold text-forest hover:text-forest-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">
          <span className="group-open:hidden">Manage this record</span>
          <span className="hidden group-open:inline">Close record controls</span>
        </summary>
        <div className="mt-2 grid gap-3 lg:grid-cols-2">
          <form action={correctAction} className="rounded-xl border border-border bg-[#fbfcf9] p-3">
            <input type="hidden" name="recordId" value={recordId} />
            <input type="hidden" name="animalId" value={animalId} />
            <input type="hidden" name="productionDate" value={productionDate} />
            <input type="hidden" name="session" value={session} />
            <label className="block text-xs font-semibold text-forest-dark">
              Correct litres · {animalCode}
              <div className="relative">
                <input key={quantityLitres} className={`${inputClass} pr-10`} name="quantityLitres" type="number" min="0" max="9999.99" step="0.01" inputMode="decimal" required defaultValue={quantityLitres.toFixed(2)} />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-normal text-muted">L</span>
              </div>
            </label>
            <p className="mt-1 text-[11px] text-muted">Current recorded amount: {quantityLitres.toFixed(2)} L</p>
            {correction.fieldErrors && Object.values(correction.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-700">{message}</p>)}
            {correction.message && <p role={correction.success ? "status" : "alert"} className={`mt-2 rounded-lg px-3 py-2 text-xs leading-5 ${correction.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{correction.message}</p>}
            <button type="submit" disabled={correctionPending} className="mt-3 min-h-10 rounded-lg bg-forest px-3.5 text-xs font-semibold text-white hover:bg-forest-dark disabled:opacity-60">
              {correctionPending ? "Saving correction…" : "Save correction"}
            </button>
          </form>

          <form action={deleteAction} onSubmit={confirmDeletion} className="rounded-xl border border-red-200 bg-red-50/60 p-3">
            <input type="hidden" name="recordId" value={recordId} />
            <h5 className="text-xs font-semibold text-red-900">Soft-delete entry</h5>
            <p className="mt-1 text-xs leading-5 text-red-800">The record is retained for audit purposes and removed from normal totals. You can record a replacement for this session afterward.</p>
            {deletion.fieldErrors && Object.values(deletion.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-800">{message}</p>)}
            {deletion.message && <p role={deletion.success ? "status" : "alert"} className="mt-2 rounded-lg bg-white px-3 py-2 text-xs leading-5 text-red-900">{deletion.message}</p>}
            <button type="submit" disabled={deletionPending} className="mt-3 min-h-10 rounded-lg border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60">
              {deletionPending ? "Deleting entry…" : "Soft-delete record"}
            </button>
          </form>
        </div>
      </details>
    </div>
  );
}
