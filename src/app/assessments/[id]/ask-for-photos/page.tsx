import { Suspense } from "react";
import { AskForPhotos } from "@/components/assessments/AskForPhotos";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AskForPhotosRoute({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="profile-page settings-page is-ready" />}>
      <AskForPhotos assessmentId={id} />
    </Suspense>
  );
}
