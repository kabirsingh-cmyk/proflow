import { Suspense } from "react";
import { ItemsPage } from "@/components/items/ItemsPage";

export default function ItemsRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ItemsPage />
    </Suspense>
  );
}
