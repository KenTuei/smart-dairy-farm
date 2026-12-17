import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { updateAnimal } from "@/backend/animals/actions";
import { getAnimalEditData } from "@/backend/animals/queries";
import { AnimalRegistrationForm } from "@/frontend/animals/components/animal-registration-form";

function SetupMessage({ children }: { children: React.ReactNode }) {
  return (
    <section role="alert" className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
      <h1 className="font-semibold">Animal editing is unavailable</h1>
      <p className="mt-1 leading-6">{children}</p>
    </section>
  );
}

async function EditAnimal({ params }: { params: Promise<{ animalId: string }> }) {
  const { animalId } = await params;
  const editData = await getAnimalEditData(animalId);
  if (editData.status === "invalid-id" || editData.status === "not-found") notFound();

  if (editData.status === "error") {
    return <SetupMessage>Farm configuration could not be checked. Confirm the database connection and try again.</SetupMessage>;
  }
  if (editData.status === "missing") {
    return <SetupMessage>No active farm is configured. Animal editing is disabled until an administrator configures the farm.</SetupMessage>;
  }
  if (editData.status === "multiple") {
    return <SetupMessage>More than one active farm is configured. This system supports one active farm at a time.</SetupMessage>;
  }

  const { animal, breeds, farmName } = editData;

  const identifier = animal.identifiers[0];
  const editAction = updateAnimal.bind(null, animal.id);

  return (
    <>
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{farmName}</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-forest-dark">Edit {animal.name || animal.animalCode}</h1>
        {animal.name && <p className="mt-1 text-sm text-muted">{animal.animalCode}</p>}
      </div>
      <AnimalRegistrationForm
        action={editAction}
        mode="edit"
        breeds={breeds}
        cancelHref={`/animals/${animal.id}`}
        successHref={`/animals/${animal.id}`}
        initialValues={{
          animalCode: animal.animalCode,
          name: animal.name ?? undefined,
          sex: animal.sex,
          breedId: animal.breedId ?? undefined,
          dateOfBirth: animal.dateOfBirth?.toISOString().slice(0, 10),
          dateAcquired: animal.dateAcquired?.toISOString().slice(0, 10),
          source: animal.source,
          color: animal.color ?? undefined,
          notes: animal.notes ?? undefined,
          identifierType: identifier?.identifierType,
          identifierValue: identifier?.value,
        }}
      />
    </>
  );
}

export default function EditAnimalPage({ params }: PageProps<"/animals/[animalId]/edit">) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <header className="mb-7 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link>
        <Link href="/animals" className="text-sm font-medium text-forest hover:underline">← Animals</Link>
      </header>
      <Suspense fallback={<div className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">Loading animal record…</div>}>
        <EditAnimal params={params} />
      </Suspense>
    </main>
  );
}
