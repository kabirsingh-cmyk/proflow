import { Suspense } from "react";
import { EditJobClient } from "@/components/schedule/EditJobClient";
import { DEFAULT_JOBS } from "@/lib/schedule";

export function generateStaticParams() {
  return DEFAULT_JOBS.map((job) => ({ id: job.id }));
}

async function EditJobInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EditJobClient jobId={id} />;
}

export default function EditJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <EditJobInner params={params} />
    </Suspense>
  );
}
