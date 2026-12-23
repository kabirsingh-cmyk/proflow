import { Suspense } from "react";
import { ScheduleRequestAssessmentPage } from "@/components/requests/ScheduleRequestAssessmentPage";

type Props = {
  params: Promise<{ id: string }>;
};

async function ScheduleRequestAssessmentInner({ params }: Props) {
  const { id } = await params;
  return <ScheduleRequestAssessmentPage requestId={id} />;
}

export default function ScheduleRequestAssessmentRoute({ params }: Props) {
  return (
    <Suspense fallback={<div className="profile-page settings-page is-ready" />}>
      <ScheduleRequestAssessmentInner params={params} />
    </Suspense>
  );
}
