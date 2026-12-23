import { Suspense } from "react";
import { JobDetail } from "@/components/schedule/JobDetail";
import { DEFAULT_JOBS } from "@/lib/schedule";

export function generateStaticParams() {
  return DEFAULT_JOBS.map((job) => ({ id: job.id }));
}

async function JobDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <JobDetail jobId={id} />;
}

export default function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <JobDetailInner params={params} />
    </Suspense>
  );
}
