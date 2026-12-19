import { redirect, notFound } from "next/navigation";
import { getOperatorManagementData } from "@/backend/operators/queries";
import { CreateOperatorForm, OperatorList } from "@/frontend/operators/operator-management";

export default async function OperatorsPage() {
  const result = await getOperatorManagementData();
  if (result.status === "anonymous") redirect("/login");
  if (result.status === "forbidden") notFound();

  if (result.status !== "ready") {
    const message = result.status === "missing"
      ? "No active farm is configured. Operator management is unavailable."
      : result.status === "multiple"
        ? "More than one active farm is configured. Operator management is unavailable."
        : "Operator accounts could not be loaded. Confirm the database connection and try again.";
    return <main className="mx-auto min-h-[60vh] w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950">{message}</section></main>;
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <header className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-sage">{result.farmName} · Owner tools</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-forest-dark">Operator management</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Create and manage operator access. Deactivation and password resets immediately invalidate existing sessions.</p></header>
      <div className="grid items-start gap-5 lg:grid-cols-[0.9fr_1.1fr]">
        <CreateOperatorForm />
        <OperatorList operators={result.operators} />
      </div>
    </main>
  );
}
