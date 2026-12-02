import { Suspense } from "react";
import { MemberForm } from "@/components/team/MemberForm";
import { DEFAULT_MEMBERS } from "@/lib/team";

export function generateStaticParams() {
  return DEFAULT_MEMBERS.map((member) => ({ id: member.id }));
}

async function EditMemberInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MemberForm memberId={id} />;
}

export default function EditMemberPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <EditMemberInner params={params} />
    </Suspense>
  );
}
