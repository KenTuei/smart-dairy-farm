import { Suspense, type ReactNode } from "react";
import { io } from "next/cache";
import { FarmWorkspaceLayout } from "@/frontend/farm/farm-workspace-layout";

async function AuthenticatedFeedingWorkspace({ children }: { children: ReactNode }) {
  await io();
  return <FarmWorkspaceLayout>{children}</FarmWorkspaceLayout>;
}

export default function FeedingLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background px-4 py-6 text-sm text-muted" role="status">Checking your farm access…</div>}>
      <AuthenticatedFeedingWorkspace>{children}</AuthenticatedFeedingWorkspace>
    </Suspense>
  );
}
