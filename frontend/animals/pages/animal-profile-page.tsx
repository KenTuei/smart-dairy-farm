import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type {
  AnimalSex,
  AnimalSource,
  AnimalStatus,
  IdentifierType,
  ParentRelationshipType,
} from "@prisma/client";
import { getAnimalProfileData } from "@/backend/animals/queries";
import { getNairobiCalendarDate } from "@/backend/animals/lifecycle-validation";
import { getNairobiDateTimeLocal } from "@/backend/animals/breeding-validation";
import { removeAnimalPhoto, uploadAnimalPhoto } from "@/backend/animals/photo-actions";
import { getAnimalMilkProductionHistory } from "@/backend/milk/queries";
import { getAnimalHealthTimeline } from "@/backend/health/queries";
import { AnimalProfilePhotoControls } from "@/frontend/animals/components/animal-profile-photo-controls";
import { AnimalBreedingProfile } from "@/frontend/animals/components/animal-breeding-profile";
import { AnimalLifecycleProfile } from "@/frontend/animals/components/animal-lifecycle-profile";

const sexLabels: Record<AnimalSex, string> = {
  FEMALE: "Female",
  MALE: "Male",
};

const sourceLabels: Record<AnimalSource, string> = {
  BORN_ON_FARM: "Born on farm",
  PURCHASED: "Purchased",
  TRANSFERRED_IN: "Transferred in",
  OTHER: "Other",
};

const statusLabels: Record<AnimalStatus, string> = {
  ACTIVE: "Active",
  SOLD: "Sold",
  DECEASED: "Deceased",
  TRANSFERRED: "Transferred",
  MISSING: "Missing",
  CULLED: "Culled",
};

const identifierLabels: Record<IdentifierType, string> = {
  EAR_TAG: "Ear tag",
  RFID: "RFID",
  TATTOO: "Tattoo",
  BRAND: "Brand",
  OTHER: "Other",
};

const relationshipLabels: Record<ParentRelationshipType, string> = {
  DAM: "Dam",
  SIRE: "Sire",
};

const cardClass = "rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6";
const headingClass = "text-lg font-semibold tracking-tight text-forest-dark";

function dateLabel(value: Date | null) {
  return value
    ? value.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";
}

function dateTimeLabel(value: Date) {
  return value.toLocaleString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi",
  });
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-b border-border pb-3 last:border-b-0 last:pb-0 sm:border-b-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}

function milkLitres(value: number | null) {
  return value === null ? "Not recorded" : `${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`;
}

async function AnimalMilkHistory({ animalId }: { animalId: string }) {
  const result = await getAnimalMilkProductionHistory(animalId);
  if (result.status !== "ready") {
    return <p role="status" className="mt-3 text-sm text-muted">Milk history is currently unavailable.</p>;
  }

  if (result.data.history.length === 0) {
    return <p className="mt-3 text-sm text-muted">No milk production sessions are recorded for this animal.</p>;
  }

  return (
    <div className="mt-4 space-y-3">
      {result.data.history.map((day) => {
        const completeness = day.sessionCompleteness === "BOTH_RECORDED" ? "Both sessions recorded"
          : day.sessionCompleteness === "MORNING_MISSING" ? "Morning not recorded"
            : day.sessionCompleteness === "EVENING_MISSING" ? "Evening not recorded" : "Both sessions not recorded";
        return (
          <article key={day.productionDate} className="rounded-xl border border-border bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-forest-dark">{dateLabel(new Date(`${day.productionDate}T00:00:00.000Z`))}</h3>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${day.sessionCompleteness === "BOTH_RECORDED" ? "bg-sage-light text-forest-dark" : "bg-[#f2f0e6] text-[#716846]"}`}>{completeness}</span>
            </div>
            <dl className="mt-3 grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Morning</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-foreground">{milkLitres(day.morning?.quantityLitres ?? null)}</dd></div>
              <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Evening</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-foreground">{milkLitres(day.evening?.quantityLitres ?? null)}</dd></div>
              <div className="rounded-lg bg-background px-3 py-2"><dt className="text-[10px] font-semibold uppercase tracking-wide text-muted">Daily total</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-forest-dark">{milkLitres(day.totalLitres)}</dd></div>
            </dl>
          </article>
        );
      })}
    </div>
  );
}

async function AnimalHealthHistory({ animalId }: { animalId: string }) {
  const result = await getAnimalHealthTimeline(animalId, { page: 1, pageSize: 5 });
  if (result.status !== "ready") return <p role="status" className="mt-3 text-sm text-muted">Health history is currently unavailable.</p>;
  if (!result.data.events.length) return <p className="mt-3 text-sm text-muted">No health records are recorded for this animal.</p>;
  return <ul className="mt-4 space-y-2">{result.data.events.map((event) => {
    const record = event.record as unknown as Record<string, unknown>;
    const summary = event.kind === "episode" ? record.symptoms
      : event.kind === "veterinary-visit" ? record.findings
        : event.kind === "treatment" ? record.treatmentName
          : event.kind === "treatment-administration" ? record.dose || record.notes || "Treatment dose recorded"
            : event.kind === "preventive-care" ? record.productName || record.careType
              : record.observations || record.outcome || "Health follow-up";
    const episodeId = event.kind === "episode" ? event.record.id
      : event.kind === "treatment-administration" ? event.record.treatment?.healthEpisodeId
        : "healthEpisodeId" in event.record ? event.record.healthEpisodeId : null;
    return <li key={`${event.kind}-${event.record.id}`} className="rounded-xl border border-border bg-white p-3"><div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-semibold text-forest-dark">{event.kind.replaceAll("-", " ")}</span><time className="text-xs text-muted">{event.occurredAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</time></div><p className="mt-1 line-clamp-2 text-sm text-muted">{String(summary)}</p>{episodeId && <Link href={`/health/episodes/${episodeId}`} className="mt-2 inline-flex min-h-8 items-center text-xs font-semibold text-forest hover:underline">View episode details →</Link>}</li>;
  })}</ul>;
}

function FarmConfigurationMessage({ message }: { message: string }) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <Link href="/animals" className="text-sm font-medium text-forest hover:underline">← Back to animals</Link>
      <section role="alert" className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 sm:p-6">
        <h1 className="font-semibold">Animal profile unavailable</h1>
        <p className="mt-1 leading-6">{message}</p>
      </section>
    </main>
  );
}

function imageUrl(value: string, animalId: string) {
  const escapedId = animalId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^/api/animals/${escapedId}/photo/(jpeg|png|webp)$`).test(value) ? value : null;
}

async function AnimalProfile({ params }: { params: Promise<{ animalId: string }> }) {
  const { animalId } = await params;
  const profile = await getAnimalProfileData(animalId);
  if (profile.status === "invalid-id" || profile.status === "not-found") notFound();

  if (profile.status === "error") {
    return <FarmConfigurationMessage message="Farm configuration could not be checked. Confirm the database connection and try again." />;
  }
  if (profile.status === "missing") {
    return <FarmConfigurationMessage message="No active farm is configured. Animal profiles are unavailable until an administrator configures the farm." />;
  }
  if (profile.status === "multiple") {
    return <FarmConfigurationMessage message="More than one active farm is configured. This system supports one active farm at a time." />;
  }

  const { animal, farmName, breed, parents, offspring, canEdit, canManageLifecycle, lifecycleEvents, hasImportedLifecycleStatus, breedingCycles, farmBulls, externalSires, canRecordHeat, canRecordService, canRecordPregnancyCheck, canRecordCalving } = profile;

  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <header className="mb-7 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm font-semibold text-forest-dark hover:text-forest">Smart Dairy Farm</Link>
        <Link href="/animals" className="inline-flex min-h-10 items-center rounded-xl border border-border bg-surface px-3.5 text-sm font-medium text-forest-dark hover:bg-surface-muted">← Animals</Link>
      </header>

      <section className="mb-7 flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">{farmName}</p>
          <h1 className="mt-1 break-words text-3xl font-semibold tracking-tight text-forest-dark sm:text-4xl">
            {animal.name || animal.animalCode}
          </h1>
          {animal.name && <p className="mt-1 text-sm text-muted">{animal.animalCode}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canEdit && <Link
            href={`/animals/${animal.id}/edit`}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark"
          >
            Edit animal
          </Link>}
          <span className="inline-flex w-fit shrink-0 rounded-full bg-sage-light px-3 py-1.5 text-sm font-semibold text-forest-dark">
            {statusLabels[animal.status]}
          </span>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className={`${cardClass} lg:col-span-2`}>
          <h2 className={headingClass}>Animal information</h2>
          <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Detail label="Animal code" value={animal.animalCode} />
            <Detail label="Name" value={animal.name || "Not provided"} />
            <Detail label="Sex" value={sexLabels[animal.sex]} />
            <Detail label="Breed" value={breed?.name ?? "Not recorded"} />
            <Detail label="Date of birth" value={dateLabel(animal.dateOfBirth)} />
            <Detail label="Date acquired" value={dateLabel(animal.dateAcquired)} />
            <Detail label="Source" value={sourceLabels[animal.source]} />
            <Detail label="Color" value={animal.color || "Not recorded"} />
            <Detail label="Record created" value={dateTimeLabel(animal.createdAt)} />
            <Detail label="Last updated" value={dateTimeLabel(animal.updatedAt)} />
          </dl>
          {breed?.description && (
            <p className="mt-5 border-t border-border pt-4 text-sm leading-6 text-muted">
              <span className="font-medium text-foreground">Breed details: </span>{breed.description}
            </p>
          )}
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Notes</h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{animal.notes || "No notes recorded."}</p>
          </div>
        </section>

        <section className={cardClass}>
          <h2 className={headingClass}>Identifiers</h2>
          {animal.identifiers.length ? (
            <ul className="mt-4 space-y-3">
              {animal.identifiers.map((identifier) => (
                <li key={identifier.id} className="rounded-xl bg-surface-muted p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">{identifier.value}</p>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${identifier.validTo ? "bg-white text-muted" : "bg-sage-light text-forest-dark"}`}>
                      {identifier.validTo ? "Expired" : "Current"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{identifierLabels[identifier.identifierType]}{identifier.isPrimary ? " · Primary" : ""}</p>
                  <p className="mt-1 text-xs leading-5 text-muted">Valid from {dateLabel(identifier.validFrom)}{identifier.validTo ? ` to ${dateLabel(identifier.validTo)}` : " · No end date"}</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">No identifiers recorded.</p>}
        </section>

        <section className={`${cardClass} lg:col-span-3`}>
          <h2 className={headingClass}>Photos</h2>
          {animal.photos.length ? (
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {animal.photos.map((photo) => {
                const src = imageUrl(photo.imageUrl, animal.id);
                return (
                  <li key={photo.id} className="overflow-hidden rounded-xl border border-border bg-surface-muted">
                    {src ? (
                      <Image
                        src={src}
                        alt={photo.caption || `Photo of ${animal.name || animal.animalCode}`}
                        width={640}
                        height={480}
                        unoptimized
                        className="h-56 w-full object-cover"
                      />
                    ) : <div className="flex h-56 items-center justify-center px-4 text-sm text-muted">Photo URL is unavailable.</div>}
                    <p className="px-3.5 py-3 text-sm text-foreground">
                      {photo.caption || "Animal photo"}{photo.isPrimary ? <span className="ml-2 text-xs font-medium text-forest">Primary</span> : null}
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">No photos recorded.</p>}
          {canEdit && (
            <AnimalProfilePhotoControls
              uploadAction={uploadAnimalPhoto.bind(null, animal.id)}
              removeAction={removeAnimalPhoto.bind(null, animal.id)}
              hasPrimaryPhoto={animal.photos.some((photo) => photo.isPrimary)}
            />
          )}
        </section>

        <section className={cardClass}>
          <h2 className={headingClass}>Parents</h2>
          {parents.length ? (
            <ul className="mt-4 space-y-3">
              {parents.map(({ relationship, animal: parent }) => (
                <li key={relationship.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                  {parent
                    ? <Link href={`/animals/${parent.id}`} className="font-medium text-forest hover:underline">{parent.name || parent.animalCode}<span className="ml-1 text-xs text-muted">({parent.animalCode})</span></Link>
                    : <span className="font-medium text-foreground">{relationship.externalSire?.name || "External sire"}{relationship.externalSire?.externalCode ? <span className="ml-1 text-xs text-muted">({relationship.externalSire.externalCode})</span> : null}</span>}
                  <span className="text-xs font-medium text-muted">{relationshipLabels[relationship.relationshipType]}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">No parentage recorded.</p>}
        </section>

        <section className={cardClass}>
          <h2 className={headingClass}>Offspring</h2>
          {offspring.length ? (
            <ul className="mt-4 space-y-3">
              {offspring.map(({ relationship, animal: child }) => (
                <li key={relationship.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                  <Link href={`/animals/${child.id}`} className="font-medium text-forest hover:underline">{child.name || child.animalCode}<span className="ml-1 text-xs text-muted">({child.animalCode})</span></Link>
                  <span className="text-xs font-medium text-muted">{relationshipLabels[relationship.relationshipType]}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted">No offspring recorded.</p>}
        </section>

        <div className="lg:col-span-3">
          <AnimalLifecycleProfile
            animalId={animal.id}
            animalCode={animal.animalCode}
            currentStatus={statusLabels[animal.status]}
            status={animal.status}
            defaultDate={getNairobiCalendarDate()}
            events={lifecycleEvents}
            canManage={canManageLifecycle}
            hasImportedStatus={hasImportedLifecycleStatus}
          />
        </div>

        <div className="lg:col-span-3">
          <AnimalBreedingProfile
            animalId={animal.id}
            animalCode={animal.animalCode}
            sex={animal.sex}
            animalStatus={animal.status}
            defaultDateTime={getNairobiDateTimeLocal()}
            cycles={breedingCycles}
            farmBulls={farmBulls}
            externalSires={externalSires}
            canRecordHeat={canRecordHeat}
            canRecordService={canRecordService}
            canRecordPregnancyCheck={canRecordPregnancyCheck}
            canRecordCalving={canRecordCalving}
          />
        </div>

        <section className={`${cardClass} lg:col-span-3`}>
          <h2 className={headingClass}>Status history</h2>
          <p className="mt-1 text-sm text-muted">This separate log records each status transition, including transitions made by a lifecycle correction.</p>
          {animal.statusHistory.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead className="bg-surface-muted text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Changed</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Previous status</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">New status</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Reason</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Recorded by</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {animal.statusHistory.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-3 text-muted">{dateTimeLabel(entry.changedAt)}</td>
                      <td className="px-3 py-3 text-muted">{entry.previousStatus ? statusLabels[entry.previousStatus] : "—"}</td>
                      <td className="px-3 py-3 font-medium text-foreground">{statusLabels[entry.newStatus]}</td>
                      <td className="max-w-sm whitespace-pre-wrap break-words px-3 py-3 text-muted">{entry.reason || "—"}</td>
                      <td className="px-3 py-3 text-muted">{entry.actor?.fullName || "Unknown user"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="mt-3 text-sm text-muted">No status changes recorded.</p>}
        </section>

        <section className={`${cardClass} lg:col-span-3`}>
          <h2 className={headingClass}>Milk production history</h2>
          <p className="mt-1 text-sm text-muted">Recorded sessions are shown separately; a missing session is not counted as zero litres.</p>
          <Suspense fallback={<p role="status" className="mt-3 text-sm text-muted">Loading milk history…</p>}>
            <AnimalMilkHistory animalId={animal.id} />
          </Suspense>
        </section>

        <section className={`${cardClass} lg:col-span-3`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className={headingClass}>Health history</h2><p className="mt-1 text-sm text-muted">Illness observations, veterinary care, treatments and follow-ups.</p></div><Link href={`/animals/${animal.id}/health`} className="inline-flex min-h-10 items-center rounded-xl border border-border px-3.5 text-sm font-semibold text-forest hover:bg-surface-muted">Full health timeline</Link></div>
          <Suspense fallback={<p role="status" className="mt-3 text-sm text-muted">Loading health history…</p>}><AnimalHealthHistory animalId={animal.id} /></Suspense>
        </section>
      </div>
    </main>
  );
}

export default function AnimalProfilePage({ params }: PageProps<"/animals/[animalId]">) {
  return (
    <Suspense fallback={<main className="mx-auto min-h-screen max-w-7xl px-4 py-10 text-sm text-muted sm:px-6">Loading animal profile…</main>}>
      <AnimalProfile params={params} />
    </Suspense>
  );
}
