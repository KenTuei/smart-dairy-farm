import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Suspense } from "react";
import { getImportHistory } from "@/backend/animals/bulk-import-queries";
import { AnimalImportUploadForm } from "@/frontend/animals/components/animal-import-upload-form";

function ConfigurationNotice({ children }: { children: React.ReactNode }) {
  return <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"><h2 className="font-semibold">Bulk import is unavailable</h2><p className="mt-1">{children}</p></section>;
}

async function AnimalImportContent() {
  const history = await getImportHistory();
  if (history.status !== "ready") {
    return <main className="mx-auto min-h-screen w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10"><ConfigurationNotice>
      {history.status === "missing" ? "No active farm is configured." : history.status === "multiple" ? "More than one active farm is configured. This system supports one active farm." : history.status === "forbidden" ? "Your farm role does not allow animal imports." : "Farm data could not be loaded. Confirm the database connection and try again."}
    </ConfigurationNotice></main>;
  }
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link>
        <Link href="/animals" className="text-sm font-medium text-forest hover:underline">← Animals</Link>
      </header>
      <div className="mb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{history.farmName}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-forest-dark sm:text-4xl">Bulk animal registration</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Upload a spreadsheet, review row-level checks, then explicitly confirm before records are saved.</p>
      </div>
      <AnimalImportUploadForm submissionId={randomUUID()} />
      <p className="mt-5 text-sm text-muted">Have a previous upload to review? <Link href="/animals/imports" className="font-semibold text-forest hover:underline">Open import history</Link>.</p>
    </main>
  );
}

export default function AnimalImportPage() {
  return <Suspense fallback={<main className="mx-auto min-h-screen w-full max-w-4xl px-4 py-8 text-sm text-muted sm:px-6 sm:py-10">Loading farm information…</main>}><AnimalImportContent /></Suspense>;
}
