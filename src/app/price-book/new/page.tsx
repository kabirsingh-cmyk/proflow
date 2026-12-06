import { Suspense } from "react";
import { PriceBookEditor } from "@/components/price-book/PriceBookEditor";

export default function NewPriceBookItemRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PriceBookEditor />
    </Suspense>
  );
}
