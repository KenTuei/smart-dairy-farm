import { Suspense, type ReactNode } from "react";
import { FarmWorkspaceLayout } from "@/frontend/farm/farm-workspace-layout";

export default function OperatorsLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background px-4 py-6 text-sm text-muted">Checking your session…</div>}>
      <FarmWorkspaceLayout>{children}</FarmWorkspaceLayout>
    </Suspense>
  );
}
