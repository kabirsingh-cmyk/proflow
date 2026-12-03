import { AskForPhotos } from "@/components/assessments/AskForPhotos";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AskForPhotosRoute({ params }: Props) {
  const { id } = await params;
  return <AskForPhotos assessmentId={id} />;
}
