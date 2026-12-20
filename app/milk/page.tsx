import { Suspense } from "react";
import { io } from "next/cache";
import { MilkLoading } from "@/frontend/milk/milk-loading";
import { DailyMilkView } from "@/frontend/milk/daily-milk-view";
import { getDailyMilkProductionData, getMilkProductionReductionWarnings, getMilkProductionReport } from "@/backend/milk/queries";
import { getNairobiProductionDate } from "@/backend/milk/validation";

type MilkPageProps = { searchParams: Promise<{ date?: string | string[]; period?: string | string[] }> };

async function DailyMilkData({ searchParams }: MilkPageProps) {
  await io();
  const params = await searchParams;
  const date = Array.isArray(params.date) ? "" : params.date;
  const selectedDate = date || getNairobiProductionDate();
  const selectedPeriod = params.period === undefined ? null : Array.isArray(params.period) ? "" : params.period;
  const [result, reportResult, warningResult] = await Promise.all([
    getDailyMilkProductionData(date || undefined),
    params.period === undefined ? Promise.resolve(null) : getMilkProductionReport(Array.isArray(params.period) ? "" : params.period, date || undefined),
    getMilkProductionReductionWarnings(date || undefined),
  ]);
  return <DailyMilkView result={result} selectedDate={selectedDate} selectedPeriod={selectedPeriod} reportResult={reportResult} warningResult={warningResult} />;
}

export default function MilkPage(props: MilkPageProps) {
  return (
    <Suspense fallback={<MilkLoading />}>
      <DailyMilkData {...props} />
    </Suspense>
  );
}
