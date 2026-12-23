import { notFound, redirect } from "next/navigation";
import { getExternalSireManagementData } from "@/backend/animals/queries";
import { ExternalSireManagement } from "@/frontend/animals/components/external-sire-management";

export default async function ExternalSireManagementPage() {
  const result = await getExternalSireManagementData();
  if (result.status === "anonymous") redirect("/login");
  if (result.status === "forbidden") notFound();
  if (result.status !== "ready") {
    const message = result.status === "missing"
      ? "No active farm is configured. External sire management is unavailable."
      : result.status === "multiple"
        ? "More than one active farm is configured. External sire management is unavailable."
        : "The external sire catalogue could not be loaded. Check the database connection and try again.";
    return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">{message}</section></main>;
  }
  return <ExternalSireManagement farmName={result.farmName} externalSires={result.externalSires} />;
}
