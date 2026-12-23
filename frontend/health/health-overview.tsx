import Link from "next/link";
import { Activity, CalendarClock, ClipboardCheck, HeartPulse, Syringe, Stethoscope } from "lucide-react";
import type { HealthOverviewData } from "@/backend/health/queries";
import { HealthRecordForms } from "@/frontend/health/health-record-forms";
import { PreventiveCarePlanForm, PreventiveCareReminderLists } from "@/frontend/health/preventive-care-reminders";

type HealthFormData = {
  animals: { id: string; animalCode: string; name: string | null; status: string }[];
  selectedAnimal: { id: string; animalCode: string; name: string | null; status: string } | null;
  episodes: { id: string; observedAt: Date; symptoms: string; status: string }[];
  treatments: { id: string; startDate: Date; treatmentName: string }[];
  animalSearch: string;
};

function Metric({ label, value, icon: Icon }: { label: string; value: number; icon: typeof HeartPulse }) {
  return <article className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5"><div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p><Icon aria-hidden="true" size={18} className="text-forest" /></div><p className="mt-3 text-2xl font-semibold tabular-nums text-forest-dark">{value.toLocaleString()}</p></article>;
}

function activityHref(item: HealthOverviewData["recentActivity"][number]) {
  return item.kind === "episode" ? `/health/episodes/${item.id}` : item.episodeId ? `/health/episodes/${item.episodeId}` : `/animals/${item.animalId}/health`;
}

export function HealthOverview({ overview, formData }: { overview: HealthOverviewData; formData: HealthFormData }) {
  const animalOptions = formData.selectedAnimal && !formData.animals.some((animal) => animal.id === formData.selectedAnimal?.id)
    ? [formData.selectedAnimal, ...formData.animals]
    : formData.animals;
  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
    <header className="rounded-3xl bg-forest-dark px-5 py-7 text-white shadow-sm sm:px-8"><p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#d4e1d1]">{overview.farmName} · Animal care</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Health & veterinary</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/75">Review health activity and enter observations, provider findings and care records.</p></header>

    <section aria-label="Health record counts" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Metric label="Health episodes" value={overview.counts.episodes} icon={HeartPulse} />
      <Metric label="Open or monitored" value={overview.counts.openEpisodes} icon={Activity} />
      <Metric label="Veterinary visits" value={overview.counts.veterinaryVisits} icon={Stethoscope} />
      <Metric label="Treatments" value={overview.counts.treatments} icon={ClipboardCheck} />
      <Metric label="Preventive care" value={overview.counts.preventiveCare} icon={Syringe} />
      <Metric label="Overdue reminders" value={overview.counts.overduePreventiveCare} icon={CalendarClock} />
    </section>
    <div className="mt-2 grid gap-3 sm:grid-cols-2"><Metric label="Due today" value={overview.counts.dueTodayPreventiveCare} icon={CalendarClock} /><Metric label="Upcoming reminders" value={overview.counts.upcomingPreventiveCare} icon={CalendarClock} /></div>
    <div className="mt-2 grid gap-3 sm:grid-cols-2"><Metric label="Treatment administrations" value={overview.counts.administrations} icon={ClipboardCheck} /><Metric label="Incomplete follow-ups · includes overdue" value={overview.counts.pendingFollowUps} icon={CalendarClock} /></div>

    <section className="mt-7 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5" aria-labelledby="health-animal-selector-title">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Choose an animal</p><h2 id="health-animal-selector-title" className="mt-1 text-lg font-semibold text-forest-dark">Open health history or enter a record</h2><p className="mt-1 text-sm text-muted">Search farm animals by code, name or current identifier. Search results are limited; use search to find the rest of the herd.</p></div>
      <form action="/health" method="get" className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-xs font-semibold text-forest-dark">Animal search<input name="animalSearch" defaultValue={formData.animalSearch} maxLength={100} placeholder="Search animal code or name" className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm font-normal text-foreground focus:border-forest focus:outline-none focus:ring-2 focus:ring-sage-light" /></label>
        <label className="text-xs font-semibold text-forest-dark">Animal<select name="animalId" defaultValue={formData.selectedAnimal?.id ?? ""} className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm font-normal text-foreground focus:border-forest focus:outline-none focus:ring-2 focus:ring-sage-light"><option value="">Choose animal…</option>{animalOptions.map((animal) => <option key={animal.id} value={animal.id}>{animal.animalCode}{animal.name ? ` · ${animal.name}` : ""} · {animal.status.toLowerCase()}</option>)}</select></label>
        <button className="min-h-11 rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">Load animal</button>
      </form>
      {formData.selectedAnimal && <div className="mt-3 flex flex-wrap gap-2"><Link href={`/animals/${formData.selectedAnimal.id}`} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-xs font-semibold text-forest hover:bg-background">Animal profile</Link><Link href={`/animals/${formData.selectedAnimal.id}/health`} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-xs font-semibold text-forest hover:bg-background">Full health timeline</Link></div>}
    </section>

    <section className="mt-7 rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Preventive care</p><h2 className="mt-1 text-lg font-semibold text-forest-dark">Upcoming and overdue reminders</h2><p className="mt-1 text-sm text-muted">A reminder is a planned task. It is completed only when actual care is explicitly recorded against it.</p></div><PreventiveCareReminderLists reminders={overview.reminders} /></section>
    <section className="mt-4"><PreventiveCarePlanForm animal={formData.selectedAnimal} /></section>

    <div className="mt-7 grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
      <section aria-labelledby="recent-health-activity" className="rounded-2xl border border-border bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-sage">Farm records</p><h2 id="recent-health-activity" className="mt-1 text-lg font-semibold text-forest-dark">Recent activity</h2></div><span className="text-xs text-muted">Latest 12 entries</span></div>
        {overview.recentActivity.length ? <ul className="mt-4 divide-y divide-border">{overview.recentActivity.map((item) => <li key={`${item.kind}-${item.id}`} className="py-3 first:pt-0 last:pb-0"><Link href={activityHref(item)} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-forest"><span className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-forest-dark"><span>{item.animalCode}{item.animalName ? ` · ${item.animalName}` : ""}</span><time className="text-xs font-medium text-muted">{new Date(item.occurredAt).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" })}</time></span><span className="mt-1 block text-xs font-semibold uppercase tracking-wide text-sage">{item.kind.replaceAll("-", " ")}</span><span className="mt-1 block line-clamp-2 text-sm text-muted">{item.summary}</span></Link></li>)}</ul> : <p className="mt-4 rounded-xl border border-dashed border-sage/50 bg-background p-5 text-sm text-muted">No health records have been entered yet.</p>}
      </section>
      <HealthRecordForms animal={formData.selectedAnimal} episodes={formData.episodes} treatments={formData.treatments} />
    </div>
  </main>;
}

export function HealthUnavailable({ message }: { message: string }) {
  return <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"><h1 className="font-semibold">Health workspace unavailable</h1><p className="mt-2 leading-6">{message}</p></section></main>;
}
