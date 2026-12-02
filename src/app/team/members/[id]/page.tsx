import { Suspense } from "react";
import { MemberDetail } from "@/components/team/MemberDetail";
import { DEFAULT_MEMBERS } from "@/lib/team";

export function generateStaticParams() {
  return DEFAULT_MEMBERS.map((member) => ({ id: member.id }));
}

async function MemberDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MemberDetail memberId={id} />;
}

export default function MemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <MemberDetailInner params={params} />
    </Suspense>
  );
}
