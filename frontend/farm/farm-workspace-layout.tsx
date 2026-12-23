import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Beef, ClipboardList, Dna, FileUp, HeartPulse, History, LayoutDashboard, Leaf, Milk, Tags, Users, Wheat } from "lucide-react";
import { authorizationFailureMessage, getFarmAuthorization, hasFarmPermission } from "@/backend/auth/authorization";
import { LogoutButton } from "@/frontend/auth/logout-button";

export async function FarmWorkspaceLayout({ children }: { children: ReactNode }) {
  const authorization = await getFarmAuthorization();
  if (authorization.status === "anonymous") redirect("/login");
  if (authorization.status !== "ready") {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-4xl items-center px-4 py-12 sm:px-6">
        <section role="alert" className="w-full rounded-3xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950 shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-amber-800">JTUEI FARM</p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight">Farm access is unavailable</h1>
          <p className="mt-2 leading-6">{authorizationFailureMessage(authorization.status)}</p>
        </section>
      </main>
    );
  }

  const { context } = authorization;
  const navigation = [
    { href: "/dashboard", label: "Dashboard", permission: "dashboard.read" as const, icon: LayoutDashboard },
    { href: "/milk", label: "Milk production", permission: "farm.records.read" as const, icon: Milk },
    { href: "/feeding", label: "Feeding", permission: "farm.records.read" as const, icon: Wheat },
    { href: "/health", label: "Health & veterinary", permission: "health.read" as const, icon: HeartPulse },
    { href: "/animals", label: "Animals", permission: "animals.read" as const, icon: Beef },
    { href: "/breeds", label: "Breeds", permission: "farm.breeds.manage" as const, icon: Tags },
    { href: "/breeding/sires", label: "External sires", permission: "breeding.externalSires.manage" as const, icon: Dna },
    { href: "/animals#register-animal", label: "Register animal", permission: "animals.register" as const, icon: ClipboardList },
    { href: "/animals/import", label: "Bulk registration", permission: "animals.import" as const, icon: FileUp },
    { href: "/animals/imports", label: "Import history", permission: "imports.read" as const, icon: History },
    { href: "/operators", label: "Operators", permission: "memberships.manageOperators" as const, icon: Users },
  ].filter((item) => hasFarmPermission(context.role, item.permission));

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-border bg-[#fbfcf9] px-4 py-6 lg:flex lg:flex-col">
        <Link href="/dashboard" className="flex items-center gap-3 rounded-xl px-2 py-1 focus-visible:outline-offset-4">
          <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-forest text-sm font-bold tracking-wide text-white shadow-sm">JF</span>
          <span className="min-w-0"><span className="block truncate text-sm font-bold tracking-[0.12em] text-forest-dark">JTUEI FARM</span><span className="mt-0.5 block text-xs text-muted">Dairy operations</span></span>
        </Link>
        <p className="mb-2 mt-10 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-sage">Workspace</p>
        <nav aria-label="Farm navigation" className="space-y-1">
          {navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#435448] transition hover:bg-sage-light hover:text-forest-dark"><Icon aria-hidden="true" size={18} strokeWidth={1.8} />{label}</Link>)}
        </nav>
        <div className="mt-auto rounded-2xl border border-border bg-surface-muted/70 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-forest-dark"><Leaf aria-hidden="true" size={15} /> Farm workspace</div>
          <p className="mt-2 text-xs leading-5 text-muted">Keep daily herd records clear, current and easy to find.</p>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border/80 bg-background/95 backdrop-blur-sm">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 lg:hidden"><span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-forest text-xs font-bold tracking-wide text-white">JF</span><span className="truncate text-xs font-bold tracking-[0.1em] text-forest-dark">JTUEI FARM</span></Link>
            <div className="hidden min-w-0 items-center gap-2 text-sm text-muted lg:flex"><Leaf aria-hidden="true" size={16} className="text-sage" /><span className="truncate">{context.farm.name}</span></div>
            <div className="ml-auto flex min-w-0 items-center gap-2.5 sm:gap-4">
              <div className="min-w-0 text-right"><span className="block max-w-[40vw] truncate text-xs font-semibold text-foreground sm:max-w-none sm:text-sm">{context.user.fullName}</span><span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-sage">{context.role.toLowerCase()}</span></div>
              <LogoutButton />
            </div>
          </div>
          <nav aria-label="Farm navigation" className="flex gap-1 overflow-x-auto border-t border-border/70 px-3 py-2 lg:hidden">
            {navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-[#435448] transition hover:bg-sage-light hover:text-forest-dark"><Icon aria-hidden="true" size={16} strokeWidth={1.8} />{label}</Link>)}
          </nav>
        </header>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
