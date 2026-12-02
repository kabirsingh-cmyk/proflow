import { Suspense } from "react";
import { CrewForm } from "@/components/team/CrewForm";
import { DEFAULT_CREWS } from "@/lib/team";

export function generateStaticParams() {
  return DEFAULT_CREWS.map((crew) => ({ id: crew.id }));
}

async function EditCrewInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CrewForm mode="edit" crewId={id} />;
}

export default function EditCrewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <EditCrewInner params={params} />
    </Suspense>
  );
}
