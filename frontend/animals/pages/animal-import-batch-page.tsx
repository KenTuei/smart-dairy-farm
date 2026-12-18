import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { getImportBatch } from "@/backend/animals/bulk-import-queries";
import { AnimalImportConfirmForm } from "@/frontend/animals/components/animal-import-confirm-form";

const rawText = (value: Prisma.JsonValue | null, key: string) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const field = value[key];
  return typeof field === "string" ? field : "";
};
const issueMessages = (value: Prisma.JsonValue | null) => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((issue) => issue && typeof issue === "object" && !Array.isArray(issue) && typeof issue.message === "string" ? [issue.message] : []);
};
const dateLabel = (value: Date) => value.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

async function AnimalImportBatchContent({ params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  const result = await getImportBatch(batchId);
  if (result.status === "not-found") notFound();
  if (result.status !== "ready") {
    const message = result.status === "missing" ? "No active farm is configured." : result.status === "multiple" ? "More than one active farm is configured." : "This import could not be loaded.";
    return <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6 sm:py-10"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">{message}</section></main>;
  }
  const { batch, farmName } = result;
  const duplicateRows = batch.rows.filter((row) => Array.isArray(row.validationErrors) && row.validationErrors.some((issue) => issue && typeof issue === "object" && !Array.isArray(issue) && issue.category === "duplicate")).length;
  const invalidRows = Math.max(0, batch.invalidRows - duplicateRows);
  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="mb-7 flex items-center justify-between gap-4"><Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link><Link href="/animals/imports" className="text-sm font-medium text-forest hover:underline">← Import history</Link></header>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{farmName}</p>
      <h1 className="mt-1 break-words text-3xl font-semibold tracking-tight text-forest-dark">Import preview</h1>
      <p className="mt-2 text-sm text-muted">{batch.originalFilename} · {batch.fileType} · uploaded {dateLabel(batch.createdAt)}</p>

      <section aria-label="Import row totals" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Total rows", batch.totalRows], ["Valid rows", batch.validRows], ["Invalid rows", invalidRows], ["Duplicate rows", duplicateRows], ["Imported", batch.importedRows]].map(([label, count]) => <div key={String(label)} className="rounded-2xl border border-border bg-surface p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p><p className="mt-1 text-2xl font-semibold text-forest-dark">{Number(count).toLocaleString()}</p></div>)}
      </section>
      <p className="mt-4 text-sm text-muted">Current status: <span className="font-semibold text-foreground">{batch.status.toLowerCase()}</span></p>
      {batch.status === "FAILED" && <section role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
        This preview could not be confirmed and is no longer available for import. No partial animal records were saved. Upload the corrected original file again to create a fresh preview; this failed import remains in history.
      </section>}

      <div className="mt-5 overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[1320px] border-collapse text-left text-sm">
          <thead className="bg-surface-muted text-xs uppercase tracking-wide text-muted"><tr>
            <th className="px-3 py-3 font-semibold">Row</th><th className="px-3 py-3 font-semibold">Animal code</th><th className="px-3 py-3 font-semibold">Name</th><th className="px-3 py-3 font-semibold">Sex</th><th className="px-3 py-3 font-semibold">Breed</th><th className="px-3 py-3 font-semibold">Dates</th><th className="px-3 py-3 font-semibold">Source / status</th><th className="px-3 py-3 font-semibold">Color</th><th className="px-3 py-3 font-semibold">Identifier</th><th className="px-3 py-3 font-semibold">Dam / sire</th><th className="px-3 py-3 font-semibold">Notes</th><th className="px-3 py-3 font-semibold">Validation</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {batch.rows.map((row) => {
              const errors = issueMessages(row.validationErrors);
              return <tr key={row.id} className="align-top">
                <td className="px-3 py-3 text-muted">{row.rowNumber}</td>
                <td className="px-3 py-3 font-semibold text-foreground">{rawText(row.rawData, "animal_code") || "—"}{row.animalId && <Link className="ml-2 block text-xs font-medium text-forest underline" href={`/animals/${row.animalId}`}>View animal</Link>}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "animal_name") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "sex") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "breed") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "date_of_birth") || "—"}<br />{rawText(row.rawData, "date_acquired") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "source") || "OTHER"}<br />{rawText(row.rawData, "status") || "ACTIVE"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "color") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "identifier_value") || "—"}</td>
                <td className="px-3 py-3 text-muted">{rawText(row.rawData, "dam_animal_code") || "—"} / {rawText(row.rawData, "sire_animal_code") || "—"}</td>
                <td className="max-w-xs whitespace-pre-wrap break-words px-3 py-3 text-muted">{rawText(row.rawData, "notes") || "—"}</td>
                <td className="max-w-sm px-3 py-3"><span className={`font-semibold ${errors.length ? "text-red-700" : row.status === "IMPORTED" ? "text-forest" : "text-muted"}`}>{row.status.toLowerCase()}</span>{errors.map((error, index) => <p key={index} className="mt-1 text-xs leading-5 text-red-700">{error}</p>)}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">Scroll horizontally to review every field on a phone or narrow screen.</p>

      {batch.status === "READY" ? <section className="mt-6"><AnimalImportConfirmForm batchId={batch.id} validRows={batch.validRows} disabled={batch.validRows === 0} /></section> : null}
      <div className="mt-6 flex flex-wrap gap-4 text-sm"><Link href="/animals/import" className="font-semibold text-forest hover:underline">Upload another file</Link><Link href="/animals" className="font-semibold text-forest hover:underline">Back to animals</Link></div>
    </main>
  );
}

export default function AnimalImportBatchPage({ params }: { params: Promise<{ batchId: string }> }) {
  return <Suspense fallback={<main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-8 text-sm text-muted sm:px-6 sm:py-10">Loading import preview…</main>}><AnimalImportBatchContent params={params} /></Suspense>;
}
