import { Suspense } from "react";
import { InventoryPage } from "@/components/inventory/InventoryPage";

export default function InventoryRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InventoryPage />
    </Suspense>
  );
}
