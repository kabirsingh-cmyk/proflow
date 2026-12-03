import { Suspense } from "react";
import { AssessmentDetail } from "@/components/assessments/AssessmentDetail";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AssessmentDetailRoute({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="profile-page settings-page is-ready" />}>
      <AssessmentDetail assessmentId={id} />
    </Suspense>
  );
}
