import { Suspense } from "react";
import { InventoryHome } from "@/components/inventory/InventoryHome";

export default function InventoryRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <InventoryHome />
    </Suspense>
  );
}
