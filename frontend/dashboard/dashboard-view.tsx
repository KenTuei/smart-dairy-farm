import Link from "next/link";
import {
  Activity,
  Baby,
  Beef,
  CalendarDays,
  Dna,
  FileUp,
  HeartPulse,
  Milk,
  Search,
  Settings2,
  Stethoscope,
  Syringe,
  Users,
  Wheat,
} from "lucide-react";
import type { AnimalStatus } from "@prisma/client";
import type { DashboardData, OperatorDashboardData, OwnerDashboardData } from "@/backend/dashboard/queries";

const statusLabels: Record<AnimalStatus, string> = {
  ACTIVE: "Active",
  SOLD: "Sold",
  DECEASED: "Deceased",
  TRANSFERRED: "Transferred",
  MISSING: "Missing",
  CULLED: "Culled",
};

const otherModuleStatuses: { title: string; description: string; icon: typeof Milk; href?: string }[] = [
  { title: "Milk production", description: "Daily morning and evening yield records.", icon: Milk, href: "/milk" },
  { title: "Breeding", description: "Track heat observations, natural mating and AI services from female animal profiles.", icon: Dna, href: "/animals" },
  { title: "Health", description: "Illness, treatment and veterinary visit records.", icon: HeartPulse, href: "/health" },
  { title: "Feeding", description: "Record feed, quantity and time for each animal.", icon: Wheat, href: "/feeding" },
];

const operatorWorkflows: { title: string; description: string; icon: typeof Milk; href?: string }[] = [
  { title: "Morning milk", description: "Enter the morning milking record.", icon: Milk, href: "/milk" },
  { title: "Evening milk", description: "Enter the evening milking record.", icon: Activity, href: "/milk" },
  { title: "Illness and treatments", description: "Record illness, treatment or a veterinary visit.", icon: Stethoscope, href: "/health" },
  { title: "Feeding", description: "Record daily feeding activities.", icon: Wheat, href: "/feeding" },
  { title: "Heat detection", description: "Record observed heat signs.", icon: CalendarDays, href: "/animals" },
  { title: "Insemination", description: "Record insemination events.", icon: Syringe, href: "/animals" },
  { title: "Pregnancy checks", description: "Record pregnancy examination outcomes.", icon: HeartPulse, href: "/animals" },
  { title: "Calving", description: "Record calving events and outcomes.", icon: Baby, href: "/animals" },
];

function MetricCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <article className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.13em] text-muted">{label}</p>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-forest-dark">{value.toLocaleString()}</p>
      <p className="mt-1 text-sm text-muted">{detail}</p>
    </article>
  );
}

function ComingSoonCard({
  title,
  description,
  icon: Icon,
}: {
  title: string;
  description: string;
  icon: typeof Milk;
}) {
  return (
    <article className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sage-light text-forest"><Icon aria-hidden="true" size={19} strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-forest-dark">{title}</h3>
            <span className="rounded-full bg-[#f2f0e6] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#716846]">Coming soon</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted">{description}</p>
        </div>
      </div>
    </article>
  );
}

function DashboardModuleCard({
  title,
  description,
  icon: Icon,
  href,
}: {
  title: string;
  description: string;
  icon: typeof Milk;
  href?: string;
}) {
  if (!href) return <ComingSoonCard title={title} description={description} icon={Icon} />;

  return (
    <Link href={href} className="group block rounded-2xl border border-border bg-surface p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sage-light text-forest"><Icon aria-hidden="true" size={19} strokeWidth={1.8} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-forest-dark">{title}</h3>
            <span className="rounded-full bg-sage-light px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-forest-dark">Available</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted">{description}</p>
          <span className="mt-3 inline-flex text-xs font-semibold text-forest">Open module <span className="ml-1 transition group-hover:translate-x-1">→</span></span>
        </div>
      </div>
    </Link>
  );
}

function RecentAnimals({ animals }: { animals: DashboardData["recentAnimals"] }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6" aria-labelledby="recent-animals-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.13em] text-sage">Herd records</p><h2 id="recent-animals-title" className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Recently registered</h2></div>
        <Link href="/animals" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3.5 text-sm font-semibold text-forest hover:bg-surface-muted"><Search aria-hidden="true" size={16} /> Search animals</Link>
      </div>
      {animals.length ? <ul className="mt-4 divide-y divide-border">
        {animals.map((animal) => <li key={animal.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0"><Link href={`/animals/${animal.id}`} className="block truncate text-sm font-semibold text-forest hover:underline">{animal.name || animal.animalCode}</Link>{animal.name && <p className="mt-0.5 truncate text-xs text-muted">{animal.animalCode}</p>}</div>
          <span className="shrink-0 rounded-full bg-sage-light px-2.5 py-1 text-xs font-medium text-forest-dark">{statusLabels[animal.status]}</span>
        </li>)}
      </ul> : <p className="mt-4 rounded-xl bg-surface-muted/70 px-4 py-5 text-sm leading-6 text-muted">No animal records are available yet.</p>}
    </section>
  );
}

function DashboardHero({ data, label, description, backgroundImage, children }: {
  data: DashboardData;
  label: string;
  description: string;
  backgroundImage?: string;
  children?: React.ReactNode;
}) {
  return (
    <section
      className="relative overflow-hidden rounded-3xl bg-forest-dark bg-cover bg-center px-5 py-7 text-white shadow-sm sm:px-8 sm:py-9"
      style={backgroundImage ? { backgroundImage } : undefined}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border border-white/10" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-2 top-8 h-44 w-44 rounded-full border border-white/10" />
      <div className="relative max-w-3xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-[#e2eadf]"><span className="h-1.5 w-1.5 rounded-full bg-[#b9cfb7]" />{label} · {data.farmName}</div>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">Welcome, {data.userName}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/75 sm:text-base">{description}</p>
        {children ? <div className="mt-6 flex flex-wrap gap-3">{children}</div> : null}
      </div>
    </section>
  );
}

export function OwnerDashboard({ data }: { data: OwnerDashboardData }) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <DashboardHero
        data={data}
        label="Owner dashboard"
        description="A current view of your herd and the tools available to manage farm operations."
        backgroundImage="linear-gradient(90deg,rgba(15,38,26,0.82),rgba(15,38,26,0.55)),url('https://images.unsplash.com/photo-1649391901952-80016a690de3?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=NHwxMJA3fDA%3D')"
      >
        <Link href="/animals#register-animal" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-forest-dark shadow-sm hover:bg-[#f2f5ef]"><Beef aria-hidden="true" size={17} /> Register animal</Link>
        <Link href="/animals/import" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/15"><FileUp aria-hidden="true" size={17} /> Bulk registration</Link>
      </DashboardHero>

      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Herd summary">
        <MetricCard label="Registered animals" value={data.totalAnimals} detail="All animal records on this farm" />
        <MetricCard label="Active animals" value={data.activeAnimals} detail="Currently marked active" />
        {data.otherAnimalStatuses.map(({ status, count }) => <MetricCard key={status} label={statusLabels[status]} value={count} detail="Animals with this status" />)}
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-5">
          <section aria-labelledby="management-title">
            <div className="mb-3 flex items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.13em] text-sage">Shortcuts</p><h2 id="management-title" className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Farm management</h2></div></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link href="/animals" className="group rounded-2xl border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-sage-light text-forest"><Beef aria-hidden="true" size={19} /></span><h3 className="mt-4 font-semibold text-forest-dark">Animal management</h3><p className="mt-1 text-sm leading-5 text-muted">Search, review and manage cow profiles.</p><span className="mt-4 inline-flex text-sm font-semibold text-forest">Open herd records <span className="ml-1 transition group-hover:translate-x-1">→</span></span>
              </Link>
              <Link href="/operators" className="group rounded-2xl border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface-muted text-forest"><Users aria-hidden="true" size={19} /></span><h3 className="mt-4 font-semibold text-forest-dark">Operator accounts</h3><p className="mt-1 text-sm leading-5 text-muted">Create and manage farm operator access.</p>
                <span className="mt-4 inline-flex text-sm font-semibold text-forest">Manage operators <span className="ml-1 transition group-hover:translate-x-1">→</span></span>
              </Link>
              <article className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:col-span-2">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface-muted text-forest"><Settings2 aria-hidden="true" size={19} /></span><h3 className="mt-4 font-semibold text-forest-dark">Farm settings</h3><p className="mt-1 text-sm leading-5 text-muted">Farm configuration and management controls are not available yet.</p><span className="mt-3 inline-flex rounded-full bg-[#f2f0e6] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#716846]">Not yet available</span>
              </article>
            </div>
          </section>
          <section aria-labelledby="owner-operations-title">
            <p className="text-xs font-semibold uppercase tracking-[0.13em] text-sage">Farm operations</p><h2 id="owner-operations-title" className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Operational modules</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">{otherModuleStatuses.map((module) => <DashboardModuleCard key={module.title} {...module} />)}</div>
          </section>
        </div>
        <RecentAnimals animals={data.recentAnimals} />
      </div>
    </main>
  );
}

export function OperatorDashboard({ data }: { data: OperatorDashboardData }) {
  return (
    <main className="mx-auto min-h-screen w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <DashboardHero data={data} label="Operator dashboard" description="Your daily workspace for farm records, animal lookup and upcoming operation entry tools.">
        <Link href="/animals" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-forest-dark shadow-sm hover:bg-[#f2f5ef]"><Search aria-hidden="true" size={17} /> Find an animal</Link>
      </DashboardHero>

      <section className="mt-5 grid gap-3 sm:grid-cols-2" aria-label="Herd summary">
        <MetricCard label="Registered animals" value={data.totalAnimals} detail="Animal profiles available to view" />
        <MetricCard label="Active animals" value={data.activeAnimals} detail="Currently marked active" />
      </section>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.3fr_0.7fr]">
        <section aria-labelledby="daily-operations-title">
          <div className="mb-3"><p className="text-xs font-semibold uppercase tracking-[0.13em] text-sage">Daily work</p><h2 id="daily-operations-title" className="mt-1 text-lg font-semibold tracking-tight text-forest-dark">Farm operations</h2><p className="mt-1 text-sm text-muted">Milk production and health entry are available here; other tools will appear as their modules are implemented.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">{operatorWorkflows.map((module) => <DashboardModuleCard key={module.title} {...module} />)}</div>
        </section>
        <RecentAnimals animals={data.recentAnimals} />
      </div>
    </main>
  );
}

export function DashboardView({ data }: { data: DashboardData }) {
  return data.role === "OWNER" ? <OwnerDashboard data={data} /> : <OperatorDashboard data={data} />;
}

export function DashboardUnavailable({ message }: { message: string }) {
  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-4xl items-center px-4 py-12 sm:px-6">
      <section role="alert" className="w-full rounded-3xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.15em] text-amber-800">JTUEI FARM</p><h1 className="mt-2 text-xl font-semibold tracking-tight">Dashboard is unavailable</h1><p className="mt-2 leading-6">{message}</p>
      </section>
    </main>
  );
}
