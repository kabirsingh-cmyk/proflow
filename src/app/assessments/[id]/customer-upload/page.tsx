import { Suspense } from "react";
import { CustomerUploadClient } from "@/components/assessments/CustomerUploadClient";

export default function CustomerUploadPage() {
  return (
    <Suspense fallback={<div className="customer-upload-page" />}>
      <CustomerUploadClient />
    </Suspense>
  );
}
