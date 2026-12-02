import { Suspense } from "react";
import { CrewDetail } from "@/components/team/CrewDetail";
import { DEFAULT_CREWS } from "@/lib/team";

export function generateStaticParams() {
  return DEFAULT_CREWS.map((crew) => ({ id: crew.id }));
}

async function CrewDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CrewDetail crewId={id} />;
}

export default function CrewDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <CrewDetailInner params={params} />
    </Suspense>
  );
}
