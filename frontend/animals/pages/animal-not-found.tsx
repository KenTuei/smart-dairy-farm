import Link from "next/link";

export default function AnimalNotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-5 py-12 sm:px-8">
      <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Animal management</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-forest-dark">Animal not found</h1>
        <p className="mt-3 text-sm leading-6 text-muted">This animal does not exist in the active farm’s records, or the profile URL is invalid.</p>
        <Link href="/animals" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark">Back to animals</Link>
      </section>
    </main>
  );
}
