"use client";

import { useActionState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  correctFeedingRecord,
  softDeleteFeedingRecord,
  type FeedingActionState,
} from "@/backend/feeding/actions";

const initialState: FeedingActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-10 w-full rounded-lg border border-border bg-white px-3 text-sm text-foreground outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";

type FeedingRecordForManagement = {
  id: string;
  feedingTime: string;
  feedName: string;
  quantity: string;
  unit: string;
  notes: string | null;
  animal: { id: string; animalCode: string; name: string | null; status: string };
};

export function FeedingRecordManagementControls({
  record,
  feedingDate,
  animals,
}: {
  record: FeedingRecordForManagement;
  feedingDate: string;
  animals: { id: string; animalCode: string; name: string | null }[];
}) {
  const router = useRouter();
  const [correction, correctAction, correctionPending] = useActionState(correctFeedingRecord, initialState);
  const [deletion, deleteAction, deletionPending] = useActionState(softDeleteFeedingRecord, initialState);

  useEffect(() => {
    if (correction.success || deletion.success) router.refresh();
  }, [correction.success, deletion.success, router]);

  function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Soft-delete this feeding record? It will be retained for audit purposes and removed from daily records.")) {
      event.preventDefault();
    }
  }

  const animalIsInactive = record.animal.status !== "ACTIVE";

  return (
    <div className="mt-3 border-t border-border pt-2">
      <details className="group">
        <summary className="min-h-9 cursor-pointer list-none rounded-lg px-1 py-2 text-xs font-semibold text-forest hover:text-forest-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest">
          <span className="group-open:hidden">Manage this record</span>
          <span className="hidden group-open:inline">Close record controls</span>
        </summary>
        <div className="mt-2 grid gap-3 lg:grid-cols-2">
          <form action={correctAction} className="rounded-xl border border-border bg-[#fbfcf9] p-3">
            <input type="hidden" name="recordId" value={record.id} />
            <h4 className="text-xs font-semibold text-forest-dark">Correct feeding details</h4>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-foreground sm:col-span-2">Animal
                <select className={inputClass} name="animalId" defaultValue={record.animal.id} required>
                  {animalIsInactive && (
                    <option value={record.animal.id}>
                      {record.animal.animalCode}{record.animal.name ? ` · ${record.animal.name}` : ""} · inactive
                    </option>
                  )}
                  {animals.map((animal) => (
                    <option key={animal.id} value={animal.id}>
                      {animal.animalCode}{animal.name ? ` · ${animal.name}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-foreground">Feed or ration
                <input className={inputClass} name="feedName" type="text" maxLength={120} required defaultValue={record.feedName} />
              </label>
              <label className="text-xs font-medium text-foreground">Feeding time
                <input className={inputClass} name="feedingTime" type="time" required defaultValue={record.feedingTime} />
              </label>
              <label className="text-xs font-medium text-foreground">Feeding date
                <input className={inputClass} name="feedingDate" type="date" required defaultValue={feedingDate} />
              </label>
              <label className="text-xs font-medium text-foreground">Quantity
                <input className={inputClass} name="quantity" type="number" min="0.001" max="999999999.999" step="0.001" required defaultValue={record.quantity} />
              </label>
              <label className="text-xs font-medium text-foreground">Unit
                <input className={inputClass} name="unit" type="text" maxLength={24} required defaultValue={record.unit} />
              </label>
              <label className="text-xs font-medium text-foreground sm:col-span-2">Notes
                <textarea className={`${inputClass} min-h-16 resize-y`} name="notes" maxLength={500} rows={2} defaultValue={record.notes ?? ""} />
              </label>
            </div>
            {correction.fieldErrors && Object.values(correction.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-700">{message}</p>)}
            {correction.message && <p role={correction.success ? "status" : "alert"} className={`mt-2 rounded-lg px-3 py-2 text-xs leading-5 ${correction.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>{correction.message}</p>}
            <button type="submit" disabled={correctionPending} className="mt-3 min-h-10 rounded-lg bg-forest px-3.5 text-xs font-semibold text-white hover:bg-forest-dark disabled:opacity-60">
              {correctionPending ? "Saving correction…" : "Save correction"}
            </button>
          </form>

          <form action={deleteAction} onSubmit={confirmDeletion} className="rounded-xl border border-red-200 bg-red-50/60 p-3">
            <input type="hidden" name="recordId" value={record.id} />
            <h4 className="text-xs font-semibold text-red-900">Soft-delete record</h4>
            <p className="mt-1 text-xs leading-5 text-red-800">This keeps an audit trail but removes the entry from daily feeding records.</p>
            {deletion.fieldErrors && Object.values(deletion.fieldErrors).flat().map((message, index) => <p key={`${index}-${message}`} className="mt-2 text-xs text-red-800">{message}</p>)}
            {deletion.message && <p role={deletion.success ? "status" : "alert"} className="mt-2 rounded-lg bg-white px-3 py-2 text-xs leading-5 text-red-900">{deletion.message}</p>}
            <button type="submit" disabled={deletionPending} className="mt-3 min-h-10 rounded-lg border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60">
              {deletionPending ? "Deleting record…" : "Soft-delete record"}
            </button>
          </form>
        </div>
      </details>
    </div>
  );
}
