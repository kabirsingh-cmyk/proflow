import { Suspense } from "react";
import { PriceBookPage } from "@/components/price-book/PriceBookPage";

export default function PriceBookRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PriceBookPage />
    </Suspense>
  );
}
