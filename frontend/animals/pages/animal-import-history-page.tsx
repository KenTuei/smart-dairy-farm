import Link from "next/link";
import { Suspense } from "react";
import { getImportHistory } from "@/backend/animals/bulk-import-queries";

const dateLabel = (value: Date) => value.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

async function AnimalImportHistoryContent() {
  const history = await getImportHistory();
  if (history.status !== "ready") {
    const message = history.status === "missing" ? "No active farm is configured." : history.status === "multiple" ? "More than one active farm is configured." : history.status === "forbidden" ? "Your farm role does not allow access to import history." : "Import history could not be loaded. Confirm the database connection and try again.";
    return <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6 sm:py-10"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">{message}</section></main>;
  }
  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="mb-7 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link>
        <div className="flex items-center gap-3"><Link href="/animals/import" className="text-sm font-semibold text-forest hover:underline">New import</Link><Link href="/animals" className="text-sm font-medium text-forest hover:underline">← Animals</Link></div>
      </header>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{history.farmName}</p>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight text-forest-dark">Import history</h1>
      <p className="mt-2 text-sm text-muted">The latest 100 farm imports are shown here.</p>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead className="bg-surface-muted text-xs uppercase tracking-wide text-muted"><tr>
            <th className="px-4 py-3 font-semibold">Date</th><th className="px-4 py-3 font-semibold">File</th><th className="px-4 py-3 font-semibold">Type</th><th className="px-4 py-3 font-semibold">Records</th><th className="px-4 py-3 font-semibold">Successful</th><th className="px-4 py-3 font-semibold">Failed</th><th className="px-4 py-3 font-semibold">Status</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {history.batches.map((batch) => <tr key={batch.id} className="hover:bg-[#fafbf8]">
              <td className="whitespace-nowrap px-4 py-3.5 text-muted">{dateLabel(batch.createdAt)}</td>
              <td className="max-w-[260px] truncate px-4 py-3.5"><Link href={`/animals/imports/${batch.id}`} className="font-semibold text-forest hover:underline">{batch.originalFilename}</Link></td>
              <td className="px-4 py-3.5 text-muted">{batch.fileType}</td>
              <td className="px-4 py-3.5 text-muted">{batch.totalRows}</td>
              <td className="px-4 py-3.5 text-muted">{batch.importedRows}</td>
              <td className="px-4 py-3.5 text-muted">{batch.invalidRows}</td>
              <td className="px-4 py-3.5"><span className="rounded-full bg-sage-light px-2.5 py-1 text-xs font-medium text-forest-dark">{batch.status.toLowerCase()}</span></td>
            </tr>)}
            {!history.batches.length && <tr><td colSpan={7} className="px-4 py-12 text-center text-sm text-muted">No imports have been submitted yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  );
}

export default function AnimalImportHistoryPage() {
  return <Suspense fallback={<main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-8 text-sm text-muted sm:px-6 sm:py-10">Loading import history…</main>}><AnimalImportHistoryContent /></Suspense>;
}
