"use client";

import { useActionState } from "react";
import Link from "next/link";
import { confirmAnimalImport, type ConfirmImportState } from "@/backend/animals/bulk-import-actions";

const initialState: ConfirmImportState = { success: false, message: "" };

export function AnimalImportConfirmForm({ batchId, validRows, disabled }: { batchId: string; validRows: number; disabled: boolean }) {
  const action = confirmAnimalImport.bind(null, batchId);
  const [state, formAction, pending] = useActionState(action, initialState);
  return (
    <form action={formAction} className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <p className="text-sm leading-6 text-foreground">This will add <strong>{validRows.toLocaleString()} valid animals</strong>. Rows with validation errors will be skipped and retained in the import record.</p>
      <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-foreground">
        <input type="checkbox" name="confirmation" value="yes" required disabled={disabled || pending} className="mt-1 size-4 accent-forest" />
        <span>I reviewed the preview and confirm importing the valid rows shown above.</span>
      </label>
      {state.message && <div role={state.success ? "status" : "alert"} className={`mt-4 rounded-xl p-3 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>
        <p>{state.message}</p>
        {state.requiresNewPreview && <Link href="/animals/import" className="mt-2 inline-block font-semibold underline underline-offset-2">Upload a fresh preview</Link>}
      </div>}
      <button type="submit" disabled={disabled || pending} className="mt-5 min-h-11 w-full rounded-xl bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
        {pending ? "Importing animals…" : state.success ? "Import completed" : "Confirm and import valid rows"}
      </button>
    </form>
  );
}
