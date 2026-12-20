import Link from "next/link";
import { CalendarDays, ChartNoAxesCombined, Milk, Sun, Sunset } from "lucide-react";
import type { MilkProductionReport, MilkQueryResult } from "@/backend/milk/queries";
import type { MilkReportPeriod } from "@/backend/milk/validation";

function amount(value: number | null) {
  return value === null ? "No entries" : `${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
}

function periodLabel(period: MilkReportPeriod) {
  return period === "WEEK" ? "Weekly" : "Monthly";
}

function TotalCard({ label, value, icon }: { label: string; value: number | null; icon: React.ReactNode }) {
  return (
    <article className="rounded-xl border border-border bg-white p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-muted">{label}</p><span className="text-forest">{icon}</span></div>
      <p className="mt-2 text-lg font-semibold tabular-nums text-forest-dark">{amount(value)}</p>
    </article>
  );
}

function CompletenessText({ status }: { status: string }) {
  const label = status === "BOTH_RECORDED" ? "Both recorded"
    : status === "MORNING_MISSING" ? "Morning missing"
      : status === "EVENING_MISSING" ? "Evening missing" : "Both missing";
  const missing = status !== "BOTH_RECORDED";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${missing ? "bg-amber-50 text-amber-800" : "bg-sage-light text-forest-dark"}`}>{label}</span>;
}

function ReportDetails({ report }: { report: MilkProductionReport }) {
  const range = `${report.startDate} – ${report.endDate}`;
  return (
    <div className="mt-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{periodLabel(report.period)} report</p><h3 className="mt-1 text-lg font-semibold text-forest-dark">{range}</h3></div>
        <p className="text-xs text-muted">{report.daysWithProduction} {report.daysWithProduction === 1 ? "day" : "days"} with recorded production · {report.cowsRecorded} {report.cowsRecorded === 1 ? "cow" : "cows"} recorded</p>
      </header>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <TotalCard label="Total production" value={report.farmTotals.totalLitres} icon={<Milk size={17} />} />
        <TotalCard label="Morning production" value={report.farmTotals.morningLitres} icon={<Sun size={17} />} />
        <TotalCard label="Evening production" value={report.farmTotals.eveningLitres} icon={<Sunset size={17} />} />
        <TotalCard label="Average per recorded day" value={report.averageDailyLitres} icon={<ChartNoAxesCombined size={17} />} />
      </div>

      {report.daysWithProduction === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-sage/50 bg-white px-4 py-8 text-center">
          <CalendarDays className="mx-auto text-sage" size={24} />
          <p className="mt-2 text-sm font-medium text-forest-dark">No milk entries in this period</p>
          <p className="mt-1 text-xs text-muted">Totals and averages will appear when production is recorded.</p>
        </div>
      ) : (
        <>
          <section className="mt-6">
            <h4 className="text-sm font-semibold text-forest-dark">Daily production</h4>
            <div className="mt-2 space-y-2">
              {report.dailyTotals.map((day) => (
                <article key={day.productionDate} className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl border border-border bg-white p-3 sm:grid-cols-4 sm:items-center">
                  <p className="text-sm font-semibold text-forest-dark">{day.productionDate}</p>
                  <p className="text-xs text-muted">Morning <span className="font-semibold text-foreground">{amount(day.morningLitres)}</span></p>
                  <p className="text-xs text-muted">Evening <span className="font-semibold text-foreground">{amount(day.eveningLitres)}</span></p>
                  <p className="text-right text-sm font-semibold tabular-nums text-forest">{amount(day.totalLitres)}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="mt-6">
            <h4 className="text-sm font-semibold text-forest-dark">Cow production and session history</h4>
            <p className="mt-1 text-xs text-muted">Missing sessions are counted only on dates when that cow has at least one recorded session.</p>
            <div className="mt-2 space-y-3">
              {report.cows.map((cow) => (
                <article key={cow.animal.id} className="rounded-xl border border-border bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <Link href={`/animals/${cow.animal.id}`} className="font-semibold text-forest hover:text-forest-dark hover:underline">{cow.animal.animalCode}{cow.animal.name ? ` · ${cow.animal.name}` : ""}</Link>
                      <p className="mt-1 text-xs text-muted">{cow.daysWithProduction} recorded {cow.daysWithProduction === 1 ? "day" : "days"}{cow.missingSessionCount ? ` · ${cow.missingSessionCount} missing session${cow.missingSessionCount === 1 ? "" : "s"}` : " · all recorded days have both sessions"}</p>
                    </div>
                    <p className="text-right text-sm font-semibold tabular-nums text-forest-dark">Total {amount(cow.totalLitres)}</p>
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <p className="rounded-lg bg-background px-3 py-2 text-xs text-muted">Morning total <strong className="ml-1 text-foreground">{amount(cow.morningLitres)}</strong></p>
                    <p className="rounded-lg bg-background px-3 py-2 text-xs text-muted">Evening total <strong className="ml-1 text-foreground">{amount(cow.eveningLitres)}</strong></p>
                  </div>
                  <div className="mt-3 space-y-2">
                    {cow.days.map((day) => (
                      <div key={day.productionDate} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs">
                        <span className="font-medium text-foreground">{day.productionDate}</span>
                        <span className="text-muted">AM {amount(day.morning?.quantityLitres ?? null)} · PM {amount(day.evening?.quantityLitres ?? null)}</span>
                        <CompletenessText status={day.sessionCompleteness} />
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export function MilkProductionReportSection({
  selectedDate,
  selectedPeriod,
  result,
}: {
  selectedDate: string;
  selectedPeriod: string | null;
  result: MilkQueryResult<MilkProductionReport> | null;
}) {
  return (
    <section className="mt-10 border-t border-sage-light pt-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Production summaries</p><h2 className="mt-1 text-xl font-semibold text-forest-dark">Weekly and monthly reports</h2></div>
        <form method="get" className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-white p-2">
          <label className="px-2 text-xs font-medium text-muted">Report type
            <select name="period" defaultValue={selectedPeriod ?? ""} required className="mt-1 block min-h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground">
              <option value="" disabled>Select period</option><option value="WEEK">Weekly · Monday to Sunday</option><option value="MONTH">Monthly · calendar month</option>
            </select>
          </label>
          <label className="px-2 text-xs font-medium text-muted">Reference date
            <input name="date" type="date" defaultValue={selectedDate} required className="mt-1 block min-h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" />
          </label>
          <button className="min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">View report</button>
        </form>
      </div>
      {selectedPeriod === null ? <p className="mt-4 rounded-xl bg-white p-4 text-sm text-muted">Choose a weekly or monthly period to view farm and cow production summaries.</p>
        : result?.status === "ready" ? <ReportDetails report={result.data} />
          : <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{result?.status === "invalid-date" ? "Choose a valid weekly or monthly reporting period and date." : result?.status === "denied" ? "You do not have access to this farm's milk reports." : "The milk report could not be loaded. Check the connection and try again."}</p>}
    </section>
  );
}
