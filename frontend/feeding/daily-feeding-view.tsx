import { ClipboardList, Wheat } from "lucide-react";
import type { DailyFeedingData, FeedingQueryResult } from "@/backend/feeding/queries";
import { FeedingRecordForm } from "@/frontend/feeding/feeding-record-form";
import { FeedingRecordManagementControls } from "@/frontend/feeding/feeding-record-management-controls";

function DailyContent({ data }: { data: DailyFeedingData }) {
  const animalsFed = new Set(data.records.map((record) => record.animal.id)).size;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sage">Daily operations</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-forest-dark sm:text-3xl">Feeding records</h1>
          <p className="mt-1 text-sm text-muted">{data.farmName} · individual animal entries</p>
        </div>
        <form method="get" className="flex items-end gap-2 rounded-xl border border-border bg-white p-2 shadow-sm">
          <label className="px-2 text-xs font-medium text-muted">Feeding date
            <input name="date" type="date" defaultValue={data.feedingDate} className="mt-1 block min-h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-forest" />
          </label>
          <button className="min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">View day</button>
        </form>
      </header>

      <section aria-label="Daily feeding summary" className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          { label: "Feedings recorded", value: data.records.length },
          { label: "Animals fed", value: animalsFed },
          { label: "Active animals", value: data.animals.length },
        ].map((item) => (
          <article key={item.label} className="rounded-2xl border border-border bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-muted">{item.label}</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums text-forest-dark">{item.value.toLocaleString()}</p>
          </article>
        ))}
      </section>

      {data.canCreate && (
        <section className="mt-6">
          {data.animals.length ? (
            <FeedingRecordForm animals={data.animals} feedingDate={data.feedingDate} feedingTime={data.feedingTime} />
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">Register an active animal before recording feeding.</p>
          )}
        </section>
      )}

      <section className="mt-8" aria-labelledby="feeding-history-title">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div><h2 id="feeding-history-title" className="text-lg font-semibold text-forest-dark">Daily activity</h2><p className="mt-1 text-sm text-muted">Records include entries for animals that may since have become inactive.</p></div>
          <span className="rounded-full bg-sage-light px-3 py-1 text-xs font-semibold text-forest-dark">{data.records.length} records</span>
        </div>
        {data.records.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sage/50 bg-white px-5 py-12 text-center">
            <ClipboardList className="mx-auto text-sage" size={30} />
            <h3 className="mt-3 font-semibold text-forest-dark">No feeding records for this date</h3>
            <p className="mt-1 text-sm text-muted">Records entered for the selected date will appear here.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm">
            <ul className="divide-y divide-border">
              {data.records.map((record) => (
                <li key={record.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sage-light text-forest"><Wheat aria-hidden="true" size={17} /></span>
                    <div className="min-w-0">
                      <p className="font-semibold text-forest-dark">{record.animal.animalCode}{record.animal.name ? ` · ${record.animal.name}` : ""}</p>
                      <p className="mt-0.5 text-sm text-foreground">{record.feedName} · {record.quantity} {record.unit}</p>
                      {record.notes && <p className="mt-1 text-xs leading-5 text-muted">{record.notes}</p>}
                      <p className="mt-1 text-xs text-muted">Entered by {record.recordedBy.fullName}{record.animal.status !== "ACTIVE" ? " · animal inactive" : ""}</p>
                      {data.canManageRecords && (
                        <FeedingRecordManagementControls record={record} feedingDate={data.feedingDate} animals={data.animals} />
                      )}
                    </div>
                  </div>
                  <time className="shrink-0 pl-12 text-sm font-semibold tabular-nums text-forest sm:pl-0">{record.feedingTime}</time>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </main>
  );
}

export function DailyFeedingView({ result, selectedDate }: { result: FeedingQueryResult<DailyFeedingData>; selectedDate: string }) {
  if (result.status === "ready") return <DailyContent data={result.data} />;
  const message = result.status === "invalid-date"
    ? "Choose a valid calendar date to view feeding records."
    : result.status === "denied"
      ? "You do not have access to this farm's feeding records."
      : "Feeding records could not be loaded. Check the connection and try again.";
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-semibold text-forest-dark">Feeding records</h1>
      <form method="get" className="mt-5 flex flex-wrap items-end gap-2">
        <label className="text-sm text-muted">Feeding date<input name="date" type="date" defaultValue={selectedDate} className="mt-1 block min-h-11 rounded-lg border border-border bg-white px-3 text-foreground" /></label>
        <button className="min-h-11 rounded-lg bg-forest px-4 text-sm font-semibold text-white">View day</button>
      </form>
      <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{message}</p>
    </main>
  );
}
