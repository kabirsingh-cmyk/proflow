import { Suspense } from "react";
import { PriceBookEditor } from "@/components/price-book/PriceBookEditor";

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
