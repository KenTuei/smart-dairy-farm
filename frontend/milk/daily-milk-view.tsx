import { Milk, Sun, Sunset, ClipboardList } from "lucide-react";
import type { MilkQueryResult, DailyMilkProductionData, DailyCowMilkSummary, MilkProductionReport, MilkProductionReductionWarning } from "@/backend/milk/queries";
import { MilkSessionEntryForm } from "@/frontend/milk/milk-session-entry-form";
import { MilkRecordManagementControls } from "@/frontend/milk/milk-record-management-controls";
import { MilkProductionReportSection } from "@/frontend/milk/milk-production-report";
import { MilkReductionWarnings } from "@/frontend/milk/milk-reduction-warnings";

function litres(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
}

function completenessLabel(cow: DailyCowMilkSummary): string {
  switch (cow.sessionCompleteness) {
    case "BOTH_RECORDED": return "Both sessions recorded";
    case "MORNING_MISSING": return "Morning session not recorded";
    case "EVENING_MISSING": return "Evening session not recorded";
    case "BOTH_MISSING": return "Both sessions not recorded";
  }
}

function SessionCard({ cow, date, session, canManageRecords }: { cow: DailyCowMilkSummary; date: string; session: "MORNING" | "EVENING"; canManageRecords: boolean }) {
  const entry = session === "MORNING" ? cow.morning : cow.evening;
  const label = session === "MORNING" ? "Morning" : "Evening";
  if (entry) {
    return (
      <div className="rounded-xl border border-sage-light bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-forest-dark">{label}</h4>
          <span className="rounded-full bg-sage-light px-2.5 py-1 text-[10px] font-semibold text-forest-dark">Recorded</span>
        </div>
        <p className="mt-3 text-2xl font-semibold tabular-nums text-forest">{litres(entry.quantityLitres)}</p>
        <p className="mt-1 text-xs text-muted">Entered by {entry.submittedBy.fullName}</p>
        {canManageRecords && <MilkRecordManagementControls
          recordId={entry.id}
          animalId={cow.animal.id}
          animalCode={cow.animal.animalCode}
          productionDate={date}
          session={session}
          quantityLitres={entry.quantityLitres}
        />}
      </div>
    );
  }

  const eligible = cow.animal.sex === "FEMALE" && cow.animal.status === "ACTIVE";
  return eligible ? (
    <MilkSessionEntryForm animalId={cow.animal.id} animalCode={cow.animal.animalCode} productionDate={date} session={session} />
  ) : (
    <div className="rounded-xl border border-dashed border-border bg-[#fbfcf9] p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-forest-dark">{label}</h4>
        <span className="rounded-full bg-[#f2f0e6] px-2.5 py-1 text-[10px] font-semibold text-[#716846]">Not recorded</span>
      </div>
      <p className="mt-3 text-sm text-muted">Recording is available for active female animals.</p>
    </div>
  );
}

function SummaryCard({ label, value, icon }: { label: string; value: number | null; icon: React.ReactNode }) {
  return (
    <article className="rounded-2xl border border-border bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted">{label}</p>
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sage-light text-forest">{icon}</span>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums text-forest-dark">{litres(value)}</p>
      {value === null && <p className="mt-1 text-xs text-muted">No entries recorded</p>}
    </article>
  );
}

function DailyContent({ data, selectedPeriod, reportResult, warningResult }: {
  data: DailyMilkProductionData;
  selectedPeriod: string | null;
  reportResult: MilkQueryResult<MilkProductionReport> | null;
  warningResult: MilkQueryResult<MilkProductionReductionWarning[]>;
}) {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sage">Daily operations</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-forest-dark sm:text-3xl">Milk production</h1>
          <p className="mt-1 text-sm text-muted">{data.farmName} · individual cow sessions</p>
        </div>
        <form method="get" className="flex items-end gap-2 rounded-xl border border-border bg-white p-2 shadow-sm">
          <label className="px-2 text-xs font-medium text-muted">Production date
            <input name="date" type="date" defaultValue={data.productionDate} className="mt-1 block min-h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-forest" />
          </label>
          <button className="min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">View day</button>
        </form>
      </header>

      <section aria-label="Farm production totals" className="mt-6 grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Morning total" value={data.farmTotals.morningLitres} icon={<Sun size={18} />} />
        <SummaryCard label="Evening total" value={data.farmTotals.eveningLitres} icon={<Sunset size={18} />} />
        <SummaryCard label="Daily total" value={data.farmTotals.totalLitres} icon={<Milk size={18} />} />
      </section>
      <MilkReductionWarnings result={warningResult} />

      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-forest-dark">Cow entries</h2><p className="mt-1 text-sm text-muted">Missing sessions remain unrecorded until entered.</p></div>
          <span className="rounded-full bg-sage-light px-3 py-1 text-xs font-semibold text-forest-dark">{data.cows.length} animals</span>
        </div>
        {data.cows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sage/50 bg-white px-5 py-12 text-center">
            <ClipboardList className="mx-auto text-sage" size={30} />
            <h3 className="mt-3 font-semibold text-forest-dark">No animals registered</h3>
            <p className="mt-1 text-sm text-muted">Registered farm animals will appear here for daily milk recording.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {data.cows.map((cow) => (
              <article key={cow.animal.id} className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><h3 className="font-semibold text-forest-dark">{cow.animal.animalCode}{cow.animal.name ? ` · ${cow.animal.name}` : ""}</h3><p className="mt-1 text-xs text-muted">{completenessLabel(cow)}</p></div>
                  <div className="rounded-xl bg-background px-3 py-2 text-right"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted">Cow total</p><p className="mt-0.5 font-semibold tabular-nums text-forest">{litres(cow.totalLitres)}</p></div>
                </div>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  <SessionCard cow={cow} date={data.productionDate} session="MORNING" canManageRecords={data.canManageRecords} />
                  <SessionCard cow={cow} date={data.productionDate} session="EVENING" canManageRecords={data.canManageRecords} />
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <MilkProductionReportSection selectedDate={data.productionDate} selectedPeriod={selectedPeriod} result={reportResult} />
    </main>
  );
}

export function DailyMilkView({ result, selectedDate, selectedPeriod, reportResult, warningResult }: {
  result: MilkQueryResult<DailyMilkProductionData>;
  selectedDate: string;
  selectedPeriod: string | null;
  reportResult: MilkQueryResult<MilkProductionReport> | null;
  warningResult: MilkQueryResult<MilkProductionReductionWarning[]>;
}) {
  if (result.status === "ready") return <DailyContent data={result.data} selectedPeriod={selectedPeriod} reportResult={reportResult} warningResult={warningResult} />;
  const message = result.status === "invalid-date"
    ? "Choose a valid calendar date to view milk production."
    : result.status === "denied"
      ? "You do not have access to this farm's milk production records."
      : "Milk production could not be loaded. Check the connection and try again.";
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-semibold text-forest-dark">Milk production</h1>
      <form method="get" className="mt-5 flex flex-wrap items-end gap-2">
        <label className="text-sm text-muted">Production date<input name="date" type="date" defaultValue={selectedDate} className="mt-1 block min-h-11 rounded-lg border border-border bg-white px-3 text-foreground" /></label>
        <button className="min-h-11 rounded-lg bg-forest px-4 text-sm font-semibold text-white">View day</button>
      </form>
      <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{message}</p>
      <MilkReductionWarnings result={warningResult} />
      <MilkProductionReportSection selectedDate={selectedDate} selectedPeriod={selectedPeriod} result={reportResult} />
    </main>
  );
}
