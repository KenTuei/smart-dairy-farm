import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { FarmWorkspaceLayout } from "@/frontend/farm/farm-workspace-layout";

async function DashboardWorkspace({ children }: { children: ReactNode }) {
  // NextAuth creates a CSRF token using randomness while checking the session.
  // Defer that request-specific work to the request, inside this Suspense boundary.
  await io();
  return <FarmWorkspaceLayout>{children}</FarmWorkspaceLayout>;
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background px-4 py-6 text-sm text-muted">Checking your session…</div>}>
      <DashboardWorkspace>{children}</DashboardWorkspace>
    </Suspense>
  );
}
