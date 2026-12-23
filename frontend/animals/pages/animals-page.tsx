import { Suspense } from "react";
import Link from "next/link";
import type { AnimalSex, AnimalStatus } from "@prisma/client";
import { AnimalRegistrationForm } from "@/frontend/animals/components/animal-registration-form";
import { getAnimalsPageData } from "@/backend/animals/queries";

const sexLabel: Record<AnimalSex, string> = {
  FEMALE: "Female",
  MALE: "Male",
};

const animalStatuses: { value: AnimalStatus; label: string }[] = [
  { value: "ACTIVE", label: "Active" },
  { value: "SOLD", label: "Sold" },
  { value: "DECEASED", label: "Deceased" },
  { value: "TRANSFERRED", label: "Transferred" },
  { value: "MISSING", label: "Missing" },
  { value: "CULLED", label: "Culled" },
];

function dateLabel(value: Date | null) {
  return value
    ? value.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : "—";
}

function SetupMessage({ children, title = "Animal registration is unavailable" }: { children: React.ReactNode; title?: string }) {
  return (
    <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 leading-6">{children}</p>
      {title === "Animal registration is unavailable" && <p className="mt-3 text-amber-900">
        An administrator can configure the farm with the documented <code className="rounded bg-amber-100 px-1.5 py-0.5">npm run farm:bootstrap</code> command.
      </p>}
    </section>
  );
}

function pageHref(search: string, status: AnimalStatus | "ALL", direction: "after" | "before", cursor: string) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (status !== "ALL") params.set("status", status);
  params.set(direction, cursor);
  return `/animals?${params.toString()}`;
}

async function AnimalWorkspace({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; after?: string | string[]; before?: string | string[] }>;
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
  if (workspace.status === "forbidden") {
    return <SetupMessage>Your farm role does not permit access to animal records.</SetupMessage>;
  }
  if (workspace.status === "invalid-cursor") {
    return <SetupMessage title="Animal list page is invalid">The page cursor is malformed or does not match the current search and status filter. Return to the first page and try again.</SetupMessage>;
  }
  if (workspace.status === "invalid-filter") {
    return <SetupMessage title="Animal status filter is invalid">Choose one of the available animal statuses and submit the filter again.</SetupMessage>;
  }

  const { search, statusFilter, animals, breeds, farmName, canRegisterAnimals, canImportAnimals, pageSize, hasPreviousPage, hasNextPage, previousCursor, nextCursor } = workspace;
  return (
      <>
        <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{farmName}</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-forest-dark">Registered animals</h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">Search and review animal profiles from your farm records.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {canImportAnimals && <Link href="/animals/import" className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-surface px-3.5 text-sm font-semibold text-forest hover:bg-surface-muted">Bulk import</Link>}
            <p className="text-sm text-muted">{animals.length} on this page</p>
          </div>
        </div>

        <form action="/animals" method="get" role="search" className="mb-5 grid gap-3 rounded-2xl border border-border bg-surface p-3 shadow-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
          <div>
            <label htmlFor="animal-search" className="text-xs font-semibold text-forest-dark">Search animals</label>
            <input
              id="animal-search"
              type="search"
              name="q"
              maxLength={100}
              defaultValue={search}
              placeholder="Code, name, or identifier"
              className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm outline-none transition placeholder:text-[#879188] focus:border-forest focus:ring-2 focus:ring-sage-light"
            />
          </div>
          <div>
            <label htmlFor="animal-status" className="text-xs font-semibold text-forest-dark">Status</label>
            <select id="animal-status" name="status" defaultValue={statusFilter} className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light sm:min-w-44">
              <option value="ALL">All statuses</option>
              {animalStatuses.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white hover:bg-forest-dark">Apply</button>
            {(search || statusFilter !== "ALL") && <Link href="/animals" className="inline-flex min-h-11 items-center rounded-xl border border-border bg-white px-4 text-sm font-medium text-foreground hover:bg-surface-muted">Reset</Link>}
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
                <tr key={animal.id} className="transition-colors hover:bg-[#f6f8f3]">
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
                  {search || statusFilter !== "ALL" ? <>
                    <p className="font-medium text-foreground">No animals match these filters.</p>
                    <p className="mt-1 text-sm text-muted">Try another search or status, or reset the filters.</p>
                    <Link href="/animals" className="mt-3 inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-semibold text-forest hover:bg-surface-muted">Reset filters</Link>
                  </> : <div className="mx-auto flex max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-[#fafbf8] text-left sm:flex-row">
                    <div
                      role="img"
                      aria-label="A black and white cow standing in a green field"
                      className="min-h-36 bg-[#dfe8dc] bg-cover bg-center sm:min-h-[190px] sm:w-2/5"
                      style={{ backgroundImage: "linear-gradient(135deg,rgba(35,70,48,0.1),rgba(35,70,48,0.35)),url('https://images.unsplash.com/photo-1781515546577-8beba382da1b?auto=format&fit=crop&fm=jpg&q=60&w=900')" }}
                    />
                    <div className="flex flex-1 flex-col items-start justify-center p-5 sm:p-6">
                      <span className="rounded-full bg-sage-light px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-forest-dark">Herd records</span>
                      <p className="mt-3 font-semibold text-forest-dark">No animals registered yet.</p>
                      <p className="mt-1 text-sm leading-6 text-muted">{canRegisterAnimals ? "Add your first animal to start building a clear, searchable herd record." : "Contact the farm owner if an animal record needs to be added."}</p>
                      {canRegisterAnimals && <Link href="#register-animal" className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">Register first animal</Link>}
                    </div>
                  </div>}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">Showing {animals.length} matching {animals.length === 1 ? "animal" : "animals"} on this page, up to {pageSize}. This is not the total herd count.</p>
          <nav aria-label="Animal list pages" className="flex flex-wrap gap-2">
            {hasPreviousPage && previousCursor && <Link href={pageHref(search, statusFilter, "before", previousCursor)} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-white px-4 text-sm font-semibold text-forest hover:bg-surface-muted">Previous page</Link>}
            {hasNextPage && nextCursor && <Link href={pageHref(search, statusFilter, "after", nextCursor)} className="inline-flex min-h-10 items-center justify-center rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">Next page</Link>}
          </nav>
        </div>

        {canRegisterAnimals && <section id="register-animal" className="mt-8 scroll-mt-32" aria-label="Register an animal">
          <AnimalRegistrationForm breeds={breeds} />
        </section>}
      </>
    );
}

export default function AnimalsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; after?: string | string[]; before?: string | string[] }>;
}) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <div className="mb-6 flex items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-sage">Farm workspace</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-forest-dark sm:text-4xl">Animals</h1></div>
        <span className="mb-1 hidden rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted sm:inline-flex">Animal management</span>
      </div>
      <Suspense fallback={<div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">Loading farm records…</div>}>
        <AnimalWorkspace searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
