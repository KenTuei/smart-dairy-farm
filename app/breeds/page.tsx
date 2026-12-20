import { notFound, redirect } from "next/navigation";
import { getBreedManagementData } from "@/backend/animals/queries";
import { BreedManagement } from "@/frontend/animals/components/breed-management";

export default async function BreedManagementPage() {
  const result = await getBreedManagementData();
  if (result.status === "anonymous") redirect("/login");
  if (result.status === "forbidden") notFound();
  if (result.status !== "ready") {
    const message = result.status === "missing"
      ? "No active farm is configured. Breed management is unavailable."
      : result.status === "multiple"
        ? "More than one active farm is configured. Breed management is unavailable."
        : "The breed catalogue could not be loaded. Check the database connection and try again.";
    return <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">{message}</section></main>;
  }
  return <BreedManagement farmName={result.farmName} breeds={result.breeds} />;
}
