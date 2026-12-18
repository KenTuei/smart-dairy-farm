"use client";

import { useActionState } from "react";
import Link from "next/link";
import { previewAnimalImport, type ImportActionState } from "@/backend/animals/bulk-import-actions";

const initialState: ImportActionState = { success: false, message: "" };

export function AnimalImportUploadForm({ submissionId }: { submissionId: string }) {
  const [state, action, pending] = useActionState(previewAnimalImport, initialState);
  return (
    <form action={action} className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-7">
      <input type="hidden" name="submissionId" value={submissionId} />
      <h2 className="text-xl font-semibold tracking-tight text-forest-dark">Upload a herd file</h2>
      <p className="mt-1 text-sm leading-6 text-muted">Choose an .xlsx or .csv file. The server checks the rows and saves a preview before anything is imported.</p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {/* Native anchors are needed so the route handler's attachment response downloads as a file. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Native navigation preserves the template download response. */}
        <a href="/animals/templates/xlsx" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-forest px-4 py-2 text-sm font-semibold text-forest hover:bg-sage-light">Download Excel template</a>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Native navigation preserves the template download response. */}
        <a href="/animals/templates/csv" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-forest px-4 py-2 text-sm font-semibold text-forest hover:bg-sage-light">Download CSV template</a>
      </div>

      <label htmlFor="animal-import-file" className="mt-6 block text-sm font-medium text-foreground">Excel or CSV file <span className="text-red-700">*</span></label>
      <input id="animal-import-file" name="file" type="file" accept=".xlsx,.csv" required disabled={pending || state.success} className="mt-2 block min-h-12 w-full rounded-xl border border-border bg-white px-3 py-2 text-sm text-foreground file:mr-3 file:min-h-8 file:rounded-lg file:border-0 file:bg-sage-light file:px-3 file:font-semibold file:text-forest disabled:opacity-60" />
      <p className="mt-2 text-xs text-muted">Maximum file size 8 MB and 10,000 rows per upload. Import the rest in another file; there is no farm-wide herd limit.</p>

      {state.message && (
        <div role={state.success ? "status" : "alert"} className={`mt-5 rounded-xl p-4 text-sm ${state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"}`}>
          <p>{state.message}</p>
          {state.success && state.batchId && (
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <span>{state.totalRows} total · {state.validRows} valid · {state.invalidRows} invalid · {state.duplicateRows} duplicate</span>
              <Link className="font-semibold underline underline-offset-2" href={`/animals/imports/${state.batchId}`}>Review import preview</Link>
            </div>
          )}
        </div>
      )}

      <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-end">
        <Link href="/animals" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-white px-5 text-sm font-semibold text-foreground hover:bg-surface-muted">Cancel</Link>
        <button type="submit" disabled={pending || state.success} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">{pending ? "Checking file…" : "Upload and preview"}</button>
      </div>
      {state.success && <p className="mt-4 text-center text-xs text-muted">To upload another file, use the “Upload another file” link from the preview page.</p>}
    </form>
  );
}
