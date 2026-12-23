import Link from "next/link";

export default function Home() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-96 w-96 rounded-full bg-sage-light/80 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-44 -left-24 h-96 w-96 rounded-full bg-[#e9e6d6] blur-3xl" />
      <section className="relative grid w-full max-w-6xl overflow-hidden rounded-[2rem] border border-border bg-surface shadow-[0_24px_80px_-40px_rgba(24,63,45,0.35)] lg:grid-cols-[1.2fr_0.8fr]">
        <div
          className="relative flex flex-col justify-center bg-cover bg-center px-7 py-12 sm:px-12 sm:py-16 lg:px-16"
          style={{
            backgroundImage: "linear-gradient(rgba(255,255,255,0.78),rgba(255,255,255,0.78)),url('https://plus.unsplash.com/premium_photo-1664299248647-71458f4d2d89?q=80&w=870&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMJA3fDA%3D')",
          }}
        >
          <div className="mb-9 flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-forest text-sm font-bold tracking-wide text-white">JF</span>
            <div>
              <p className="text-sm font-bold tracking-[0.13em] text-forest-dark">JTUEI FARM</p>
              <p className="mt-0.5 text-xs text-muted">Farm operations workspace</p>
            </div>
          </div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-sage">A calmer way to manage the day</p>
          <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-tight text-forest-dark sm:text-5xl lg:text-6xl">
            Smart Dairy Farm <span className="text-[#7b9079]">Management</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted sm:text-lg">
            A clear, dependable workspace for herd records and the daily work that keeps your farm moving.
          </p>
          <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Link className="inline-flex min-h-12 items-center justify-center rounded-xl bg-forest px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-forest-dark" href="/login">
              Sign in to your farm <span aria-hidden="true" className="ml-2">→</span>
            </Link>
            <span className="text-sm text-muted">Secure access for farm team members</span>
          </div>
        </div>
        <div
          role="img"
          aria-label="Dairy farm landscape"
          className="relative hidden min-h-[520px] overflow-hidden bg-cover bg-center p-8 lg:flex lg:items-end"
          style={{
            backgroundImage: "linear-gradient(180deg,rgba(15,38,26,0.08) 5%,rgba(15,38,26,0.48) 100%),url('https://images.unsplash.com/photo-1641939193329-7071068dc40f?q=80&w=1631&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMJA3fDA%3D')",
          }}
        >
          <div className="absolute right-[-4rem] top-[-4rem] h-80 w-80 rounded-full border border-white/70" />
          <div className="absolute right-6 top-10 h-64 w-64 rounded-full border border-white/60" />
          <div className="relative w-full rounded-2xl border border-white/80 bg-white/85 p-6 shadow-sm backdrop-blur-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sage">Made for the rhythm of the farm</p>
            <p className="mt-2 text-xl font-semibold tracking-tight text-forest-dark">One trusted place for your herd records.</p>
            <div className="mt-5 flex items-center gap-2 text-sm text-muted"><span className="h-2 w-2 rounded-full bg-forest" /> JTUEI FARM workspace</div>
          </div>
        </div>
      </section>
    </main>
  );
}
