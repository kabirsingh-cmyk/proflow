import { Suspense } from "react";
import { SalesPipelineBoard } from "@/components/sales/SalesPipelineBoard";

export default function SalesPipelinePage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <SalesPipelineBoard />
    </Suspense>
  );
}
