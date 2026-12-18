import { Suspense } from "react";
import DashboardContent from "@/app/dashboard/dashboard-content";
import { DashboardLoading } from "@/frontend/dashboard/dashboard-loading";

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <DashboardContent />
    </Suspense>
  );
}
