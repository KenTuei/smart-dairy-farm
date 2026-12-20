import Link from "next/link";
import { Activity, AlertCircle } from "lucide-react";
import type { MilkProductionReductionWarning, MilkQueryResult } from "@/backend/milk/queries";

function litres(value: number) {
  return `${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
}

export function MilkReductionWarnings({ result }: { result: MilkQueryResult<MilkProductionReductionWarning[]> }) {
  if (result.status === "denied" || result.status === "invalid-date") {
    return <p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Production warnings could not be loaded for this date.</p>;
  }
  if (result.status !== "ready") {
    return <p role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">Production warnings are temporarily unavailable.</p>;
  }

  return (
    <section aria-labelledby="milk-reduction-heading" className="mt-7 rounded-2xl border border-amber-200 bg-[#fffdf6] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><Activity size={18} /></span>
        <div>
          <h2 id="milk-reduction-heading" className="text-base font-semibold text-forest-dark">Production reduction to inspect</h2>
          <p className="mt-1 text-xs leading-5 text-muted">Informational prompts based on complete daily records only. This is not a diagnosis or an indication of cause.</p>
        </div>
      </div>
      {result.data.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-amber-200 bg-white/70 px-4 py-5 text-center">
          <AlertCircle className="mx-auto text-amber-700" size={20} />
          <p className="mt-2 text-sm font-medium text-forest-dark">No qualifying production reductions</p>
          <p className="mt-1 text-xs text-muted">Warnings appear only when at least five complete baseline days are available and both reduction thresholds are met.</p>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {result.data.map((warning) => (
            <article key={warning.animal.id} className="rounded-xl border border-amber-100 bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <Link href={`/animals/${warning.animal.id}`} className="font-semibold text-forest hover:underline">{warning.animal.animalCode}{warning.animal.name ? ` · ${warning.animal.name}` : ""}</Link>
                  <p className="mt-1 text-xs text-muted">Latest complete day: {warning.latestCompleteDate} · {warning.baselineDays} complete baseline days</p>
                </div>
                <span className="w-fit rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">Potential production reduction</span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-medium uppercase tracking-wide text-muted">Latest day</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-forest-dark">{litres(warning.latestDailyLitres)}</dd></div>
                <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-medium uppercase tracking-wide text-muted">Baseline average</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-forest-dark">{litres(warning.baselineAverageLitres)}</dd></div>
                <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-medium uppercase tracking-wide text-muted">Reduction</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-amber-900">{litres(warning.reductionLitres)}</dd></div>
                <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-medium uppercase tracking-wide text-muted">Change</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-amber-900">{warning.reductionPercent.toFixed(1)}%</dd></div>
              </dl>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
