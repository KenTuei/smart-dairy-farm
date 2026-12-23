import { Suspense, type ReactNode } from "react";
import { FarmWorkspaceLayout } from "@/frontend/farm/farm-workspace-layout";

export default function BreedingLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div role="status" className="min-h-screen bg-background px-4 py-6 text-sm text-muted">Checking your farm access…</div>}><FarmWorkspaceLayout>{children}</FarmWorkspaceLayout></Suspense>;
}
