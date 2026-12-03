import { Suspense } from "react";
import { QuoteDetail } from "@/components/quotes/QuoteDetail";

type Props = {
  params: Promise<{ id: string }>;
};

async function QuoteDetailInner({ params }: Props) {
  const { id } = await params;
  return <QuoteDetail quoteId={id} />;
}

export default function QuoteDetailRoute({ params }: Props) {
  return (
    <Suspense fallback={<div className="profile-page settings-page is-ready" />}>
      <QuoteDetailInner params={params} />
    </Suspense>
  );
}
