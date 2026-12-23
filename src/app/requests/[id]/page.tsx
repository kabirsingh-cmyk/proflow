import { Suspense } from "react";
import { RequestDetailPage } from "@/components/requests/RequestDetailPage";

type Props = {
  params: Promise<{ id: string }>;
};

async function RequestDetailInner({ params }: Props) {
  const { id } = await params;
  return <RequestDetailPage requestId={id} />;
}

export default function RequestDetailRoute({ params }: Props) {
  return (
    <Suspense fallback={<div className="profile-page settings-page is-ready" />}>
      <RequestDetailInner params={params} />
    </Suspense>
  );
}
