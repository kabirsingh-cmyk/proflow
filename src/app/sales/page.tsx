import { Suspense } from "react";
import { SalesPage } from "@/components/sales/SalesPage";

export default function SalesRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <SalesPage />
    </Suspense>
  );
}
