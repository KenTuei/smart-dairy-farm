export function MilkLoading() {
  return (
    <main className="mx-auto min-h-[65vh] w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8" aria-busy="true">
      <section className="animate-pulse" aria-label="Loading milk production">
        <p role="status" className="mb-4 text-sm font-medium text-forest">Loading daily milk records…</p>
        <div className="h-28 rounded-3xl bg-forest-dark" />
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((item) => <div key={item} className="h-28 rounded-2xl border border-border bg-surface" />)}
        </div>
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((item) => <div key={item} className="h-40 rounded-2xl border border-border bg-surface" />)}
        </div>
      </section>
    </main>
  );
}
