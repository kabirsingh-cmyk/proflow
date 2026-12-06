import { Suspense } from "react";
import { PriceBookEditor } from "@/components/price-book/PriceBookEditor";
import { DEFAULT_PRICE_BOOK_ITEMS } from "@/lib/price-book";

export function generateStaticParams() {
  return DEFAULT_PRICE_BOOK_ITEMS.map((item) => ({ id: item.id }));
}

type Props = {
  params: Promise<{ id: string }>;
};

export default async function PriceBookItemRoute({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <PriceBookEditor itemId={id} />
    </Suspense>
  );
}
