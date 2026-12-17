export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-16 sm:px-8">
      <section className="w-full max-w-3xl rounded-3xl border border-border bg-surface px-7 py-12 shadow-sm sm:px-12 sm:py-16">
        <div className="mb-8 inline-flex items-center gap-2 rounded-full bg-sage-light px-3 py-1.5 text-sm font-medium text-forest-dark">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-forest" />
          Farm operations workspace
        </div>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-forest-dark sm:text-5xl">
          Smart Dairy Farm
          <span className="block text-foreground">Management System</span>
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-muted sm:text-lg">
          A clear, dependable workspace for managing your herd and the work that
          keeps your farm moving.
        </p>
        <div className="mt-10 border-t border-border pt-6 text-sm text-muted">
          Your farm workspace is ready to be configured.
        </div>
      </section>
    </main>
  );
}
