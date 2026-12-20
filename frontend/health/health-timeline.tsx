import Link from "next/link";
import type { getAnimalHealthTimeline, getHealthEpisodeDetail } from "@/backend/health/queries";

type TimelineData = Extract<Awaited<ReturnType<typeof getAnimalHealthTimeline>>, { status: "ready" }>['data'];
type EpisodeData = Extract<Awaited<ReturnType<typeof getHealthEpisodeDetail>>, { status: "ready" }>['data'];
const eventLabels: Record<string, string> = { episode: "Health episode", "veterinary-visit": "Veterinary visit", treatment: "Treatment", "treatment-administration": "Dose administered", "preventive-care": "Preventive care", "follow-up": "Follow-up" };

function eventSummary(event: TimelineData["events"][number]): string {
  const record = event.record as unknown as Record<string, unknown>;
  if (event.kind === "episode") return String(record.symptoms);
  if (event.kind === "veterinary-visit") return String(record.findings);
  if (event.kind === "treatment") return String(record.treatmentName);
  if (event.kind === "treatment-administration") return [record.dose, record.notes].filter(Boolean).join(" · ") || "Treatment dose recorded";
  if (event.kind === "preventive-care") return [record.careType, record.productName].filter(Boolean).join(" · ");
  return [record.outcome, record.observations].filter(Boolean).join(" · ") || "Follow-up recorded";
}

export function HealthTimeline({ data }: { data: TimelineData }) {
  return <section aria-labelledby="animal-health-timeline-title" className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Animal health</p><h1 id="animal-health-timeline-title" className="mt-1 text-2xl font-semibold tracking-tight text-forest-dark">Health timeline</h1><p className="mt-1 text-sm text-muted">Events are shown newest first. Inactive animals remain available in their historical records.</p></div><Link href={`/health?animalId=${encodeURIComponent(data.animalId)}`} className="inline-flex min-h-10 items-center rounded-xl bg-forest px-3.5 text-sm font-semibold text-white hover:bg-forest-dark">Add health record</Link></div>
    {data.events.length ? <ol className="mt-5 space-y-3">{data.events.map((event) => {
      const episodeId = event.kind === "episode" ? event.record.id
        : event.kind === "treatment-administration" ? event.record.treatment?.healthEpisodeId
          : "healthEpisodeId" in event.record ? event.record.healthEpisodeId : null;
      const href = episodeId ? `/health/episodes/${episodeId}` : null;
      return <li key={`${event.kind}-${event.record.id}`} className="rounded-xl border border-border bg-background p-4"><div className="flex flex-wrap items-start justify-between gap-2"><span className="rounded-full bg-sage-light px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-forest-dark">{eventLabels[event.kind]}</span><time className="text-xs font-medium text-muted">{event.occurredAt.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</time></div><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{eventSummary(event)}</p>{href && <Link href={href} className="mt-2 inline-flex min-h-9 items-center text-xs font-semibold text-forest hover:underline">Open linked episode →</Link>}</li>;
    })}</ol> : <p className="mt-5 rounded-xl border border-dashed border-sage/50 p-8 text-center text-sm text-muted">No health history has been recorded for this animal.</p>}
    <nav aria-label="Health timeline pages" className="mt-5 flex items-center justify-between border-t border-border pt-4"><span className="text-xs text-muted">Page {data.page}</span><div className="flex gap-2">{data.page > 1 && <Link href={`?page=${data.page - 1}`} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-semibold text-forest">Previous</Link>}{data.hasMore && <Link href={`?page=${data.page + 1}`} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-semibold text-forest">Next</Link>}</div></nav>
  </section>;
}

export function HealthEpisodeDetails({ episode }: { episode: EpisodeData }) {
  const dateTime = (value: Date) => value.toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });
  const card = "rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5";
  return <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Link href={`/animals/${episode.animal.id}/health`} className="text-sm font-semibold text-forest hover:underline">← Animal health timeline</Link><Link href={`/animals/${episode.animal.id}`} className="text-sm font-semibold text-forest hover:underline">Animal profile</Link></div>
    <header className="mt-4 rounded-3xl bg-forest-dark p-5 text-white sm:p-7"><p className="text-xs font-semibold uppercase tracking-wide text-[#d4e1d1]">{episode.animal.animalCode}{episode.animal.name ? ` · ${episode.animal.name}` : ""}</p><h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Health episode</h1><p className="mt-2 text-sm text-white/75">Observed {dateTime(episode.observedAt)} · {episode.severity ?? "Severity not recorded"} · {episode.status}</p><p className="mt-1 text-xs text-white/75">Reported by {episode.reportedBy.fullName}</p></header>
    <section className={`${card} mt-4`}><h2 className="font-semibold text-forest-dark">Symptoms and observations</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-6">{episode.symptoms}</p><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted">{episode.observations || "No additional observations recorded."}</p></section>
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <section className={card}><h2 className="font-semibold text-forest-dark">Veterinary visits</h2>{episode.veterinaryVisits.length ? <ul className="mt-3 space-y-3">{episode.veterinaryVisits.map((visit) => <li key={visit.id} className="rounded-xl bg-background p-3"><time className="text-xs text-muted">{dateTime(visit.visitedAt)}</time><p className="mt-1 text-sm font-medium">{visit.providerName || "Provider not recorded"}{visit.clinicName ? ` · ${visit.clinicName}` : ""}</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted">{visit.findings}</p>{visit.diagnosis && <p className="mt-2 text-sm"><span className="font-medium">Diagnosis recorded: </span>{visit.diagnosis}</p>}{visit.recommendations && <p className="mt-1 text-sm text-muted">{visit.recommendations}</p>}</li>)}</ul> : <p className="mt-3 text-sm text-muted">No veterinary visits linked.</p>}</section>
      <section className={card}><h2 className="font-semibold text-forest-dark">Treatments and administrations</h2>{episode.treatments.length ? <ul className="mt-3 space-y-3">{episode.treatments.map((treatment) => <li key={treatment.id} className="rounded-xl bg-background p-3"><p className="font-medium text-foreground">{treatment.treatmentName}</p><p className="mt-1 text-xs text-muted">{treatment.medicationName || "No medication specified"}{treatment.dosage ? ` · ${treatment.dosage}` : ""}{treatment.route ? ` · ${treatment.route}` : ""}{treatment.frequency ? ` · ${treatment.frequency}` : ""}</p><p className="mt-1 text-xs text-muted">Start date: {treatment.startDate.toLocaleDateString("en-KE", { timeZone: "UTC" })} · End date: {treatment.endDate ? treatment.endDate.toLocaleDateString("en-KE", { timeZone: "UTC" }) : "Ongoing"}</p>{treatment.instructions && <p className="mt-2 whitespace-pre-wrap text-sm">{treatment.instructions}</p>}{treatment.administrations.length ? <ul className="mt-3 border-t border-border pt-2">{treatment.administrations.map((dose) => <li key={dose.id} className="py-1 text-xs text-muted">{dateTime(dose.administeredAt)}{dose.dose ? ` · ${dose.dose}` : ""}{dose.notes ? ` · ${dose.notes}` : ""} · Administered by {dose.administeredBy.fullName}</li>)}</ul> : <p className="mt-2 text-xs text-muted">No doses recorded.</p>}</li>)}</ul> : <p className="mt-3 text-sm text-muted">No treatments linked.</p>}</section>
      <section className={`${card} lg:col-span-2`}><h2 className="font-semibold text-forest-dark">Follow-ups</h2>{episode.followUps.length ? <ul className="mt-3 grid gap-3 sm:grid-cols-2">{episode.followUps.map((followUp) => <li key={followUp.id} className="rounded-xl bg-background p-3"><p className="text-sm font-medium">Scheduled {dateTime(followUp.scheduledAt)}</p>{followUp.completedAt && <p className="mt-1 text-xs text-muted">Completed {dateTime(followUp.completedAt)}</p>}<p className="mt-2 whitespace-pre-wrap text-sm">{followUp.observations || "No observations recorded."}</p>{followUp.outcome && <p className="mt-1 text-xs font-semibold text-forest">Outcome: {followUp.outcome}</p>}</li>)}</ul> : <p className="mt-3 text-sm text-muted">No follow-ups linked.</p>}</section>
    </div>
  </main>;
}
