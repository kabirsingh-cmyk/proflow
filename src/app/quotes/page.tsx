import { Suspense } from "react";
import { QuotesList } from "@/components/quotes/QuotesList";

export default function QuotesPage() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <QuotesList />
    </Suspense>
  );
}
