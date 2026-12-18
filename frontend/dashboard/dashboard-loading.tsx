export function DashboardLoading() {
  return (
    <main className="mx-auto min-h-[60vh] w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8" aria-busy="true">
      <section className="animate-pulse" aria-label="Loading dashboard">
        <p role="status" className="mb-4 text-sm font-medium text-forest">Preparing your dashboard…</p>
        <div className="rounded-3xl bg-forest-dark px-5 py-7 shadow-sm sm:px-8 sm:py-9">
          <div aria-hidden="true" className="h-5 w-36 rounded-full bg-white/20" />
          <div aria-hidden="true" className="mt-5 h-9 w-64 max-w-full rounded-lg bg-white/20" />
          <div aria-hidden="true" className="mt-3 h-4 w-full max-w-xl rounded bg-white/15" />
          <div aria-hidden="true" className="mt-2 h-4 w-2/3 max-w-md rounded bg-white/15" />
        </div>
        <div aria-hidden="true" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="h-28 rounded-2xl border border-border bg-surface p-5 shadow-sm">
              <div className="h-3 w-28 rounded bg-sage-light" />
              <div className="mt-4 h-7 w-16 rounded bg-[#e4ebe2]" />
              <div className="mt-2 h-3 w-36 max-w-full rounded bg-[#edf0e9]" />
            </div>
          ))}
        </div>
        <div aria-hidden="true" className="mt-6 grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="h-64 rounded-2xl border border-border bg-surface shadow-sm" />
          <div className="h-64 rounded-2xl border border-border bg-surface shadow-sm" />
        </div>
      </section>
    </main>
  );
}
