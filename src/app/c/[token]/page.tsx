import { PublicRecordPage } from "@/components/customer-links/PublicRecordPage";

export const metadata = {
  robots: { index: false, follow: false },
};

type Props = {
  params: Promise<{ token: string }>;
};

export default async function CustomerRecordLinkPage({ params }: Props) {
  const { token } = await params;
  return <PublicRecordPage token={token} />;
}
