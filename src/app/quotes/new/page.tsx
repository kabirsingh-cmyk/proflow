import { Suspense } from "react";
import { QuoteWizard } from "@/components/quotes/QuoteWizard";

export default function NewQuoteRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <QuoteWizard />
    </Suspense>
  );
}
