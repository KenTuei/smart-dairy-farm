import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { FarmWorkspaceLayout } from "@/frontend/farm/farm-workspace-layout";

async function AuthenticatedHealthWorkspace({ children }: { children: ReactNode }) {
  await io();
  return <FarmWorkspaceLayout>{children}</FarmWorkspaceLayout>;
}

export default function HealthLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div role="status" className="min-h-screen bg-background px-4 py-6 text-sm text-muted">Checking your farm access…</div>}><AuthenticatedHealthWorkspace>{children}</AuthenticatedHealthWorkspace></Suspense>;
}
