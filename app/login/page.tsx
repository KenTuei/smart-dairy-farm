import type { Metadata } from "next";
import { LoginForm } from "@/frontend/auth/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-8 sm:py-12">
      <section className="grid w-full max-w-6xl overflow-hidden rounded-[2rem] border border-border bg-surface shadow-[0_24px_80px_-40px_rgba(24,63,45,0.38)] lg:min-h-[650px] lg:grid-cols-[1fr_0.9fr]">
        <div
          role="img"
          aria-label="Dairy farm landscape"
          className="relative flex min-h-[230px] items-end overflow-hidden bg-[#294c37] bg-cover bg-center p-6 sm:min-h-[300px] sm:p-9 lg:min-h-full lg:p-12"
          style={{
            backgroundImage: "linear-gradient(180deg,rgba(15,38,26,0.08) 5%,rgba(15,38,26,0.78) 100%),url('https://plus.unsplash.com/premium_photo-1664299254721-63fa035b1f42?q=80&w=870&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMJA3fDA%3D')",
          }}
        >
          <div className="relative max-w-lg text-white">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/20 px-3 py-1.5 text-xs font-semibold tracking-[0.12em] backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#c4d7b8]" /> JTUEI FARM
            </div>
            <h2 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Welcome back to your farm.</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/85 sm:text-base">Sign in to continue caring for your herd and keeping daily records in one place.</p>
          </div>
        </div>
        <div className="flex items-center justify-center px-6 py-9 sm:px-12 sm:py-12 lg:px-14">
          <div className="w-full max-w-md">
            <div className="mb-8 flex items-center gap-3">
              <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-2xl bg-forest text-sm font-bold tracking-wide text-white">JF</span>
              <div><p className="text-sm font-bold tracking-[0.13em] text-forest-dark">JTUEI FARM</p><p className="mt-0.5 text-xs text-muted">Smart Dairy Farm Management</p></div>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-forest-dark">Sign in</h1>
            <p className="mt-2 text-sm leading-6 text-muted">Use your farm account to continue to your workspace.</p>
            <LoginForm />
            <p className="mt-7 border-t border-border pt-5 text-center text-xs leading-5 text-muted">Access is provided by your farm administrator.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
