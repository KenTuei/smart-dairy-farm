import { Suspense } from "react";
import Link from "next/link";
import type { AnimalSex } from "@prisma/client";
import { AnimalRegistrationForm } from "@/frontend/animals/components/animal-registration-form";
import { getAnimalsPageData } from "@/backend/animals/queries";

const sexLabel: Record<AnimalSex, string> = {
  FEMALE: "Female",
  MALE: "Male",
};

function dateLabel(value: Date | null) {
  return value
    ? value.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "—";
}

function SetupMessage({ children }: { children: React.ReactNode }) {
  return (
    <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
      <h2 className="font-semibold">Animal registration is unavailable</h2>
      <p className="mt-1 leading-6">{children}</p>
      <p className="mt-3 text-amber-900">
        An administrator can configure the farm with the documented <code className="rounded bg-amber-100 px-1.5 py-0.5">npm run farm:bootstrap</code> command.
      </p>
    </section>
  );
}

async function AnimalWorkspace({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const workspace = await getAnimalsPageData(searchParams);

  if (workspace.status === "missing") {
    return <SetupMessage>No active farm is configured yet. Registration is disabled until an administrator bootstraps the first farm.</SetupMessage>;
  }
  if (workspace.status === "multiple") {
    return <SetupMessage>More than one active farm was found. This version supports one active farm; disable extra farms before continuing.</SetupMessage>;
  }
  if (workspace.status === "error") {
    return <SetupMessage>Farm records could not be loaded. Confirm the PostgreSQL connection and that the database is available, then reload this page.</SetupMessage>;
  }

  const { search, animals, breeds, farmName } = workspace;
  return (
      <>
        <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{farmName}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-forest-dark">Registered animals</h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/animals/import" className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-surface px-3.5 text-sm font-semibold text-forest hover:bg-surface-muted">Bulk import</Link>
            <p className="text-sm text-muted">{animals.length === 100 ? "Latest 100 records" : `${animals.length} ${animals.length === 1 ? "animal" : "animals"}`}</p>
          </div>
        </div>

        <form action="/animals" method="get" role="search" className="mb-4 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="animal-search" className="sr-only">Search by code, name, or identifier</label>
          <input
            id="animal-search"
            type="search"
            name="q"
            maxLength={100}
            defaultValue={search}
            placeholder="Search code, name, or identifier"
            className="min-h-11 w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light sm:max-w-md"
          />
          <div className="flex gap-2">
            <button type="submit" className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark">Search</button>
            {search && <Link href="/animals" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 text-sm font-medium text-foreground hover:bg-surface-muted">Clear</Link>}
          </div>
        </form>

        <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead className="bg-surface-muted text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Animal</th>
                <th scope="col" className="px-4 py-3 font-semibold">Identifier</th>
                <th scope="col" className="px-4 py-3 font-semibold">Sex</th>
                <th scope="col" className="px-4 py-3 font-semibold">Breed</th>
                <th scope="col" className="px-4 py-3 font-semibold">Date of birth</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {animals.map((animal) => (
                <tr key={animal.id} className="hover:bg-[#fafbf8]">
                  <td className="px-4 py-3.5">
                    <Link href={`/animals/${animal.id}`} className="font-semibold text-forest hover:text-forest-dark hover:underline">
                      {animal.name || animal.animalCode}
                    </Link>
                    {animal.name && <p className="mt-0.5 text-xs text-muted">{animal.animalCode}</p>}
                  </td>
                  <td className="px-4 py-3.5 text-muted">{animal.identifiers[0]?.value ?? "—"}</td>
                  <td className="px-4 py-3.5 text-muted">{sexLabel[animal.sex]}</td>
                  <td className="px-4 py-3.5 text-muted">{animal.breed?.name ?? "—"}</td>
                  <td className="px-4 py-3.5 text-muted">{dateLabel(animal.dateOfBirth)}</td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex rounded-full bg-sage-light px-2.5 py-1 text-xs font-medium text-forest-dark">{animal.status.toLowerCase()}</span>
                  </td>
                </tr>
              ))}
              {animals.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-12 text-center">
                  <p className="font-medium text-foreground">{search ? "No animals match this search." : "No animals registered yet."}</p>
                  <p className="mt-1 text-sm text-muted">{search ? "Try a different code, name, or identifier." : "Use the form to add the first animal to this farm."}</p>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">The list shows the 100 most recently registered animals. Scroll horizontally on smaller screens to see all columns.</p>

        <section className="mt-8" aria-label="Register an animal">
          <AnimalRegistrationForm breeds={breeds} />
        </section>
      </>
    );
}

export default function AnimalsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="mb-8 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link>
        <span className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted">Animal management</span>
      </header>
      <div className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight text-forest-dark sm:text-4xl">Animals</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">Keep herd records organized and easy to find.</p>
      </div>
      <Suspense fallback={<div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">Loading farm records…</div>}>
        <AnimalWorkspace searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
