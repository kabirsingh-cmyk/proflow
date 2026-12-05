import { Suspense } from "react";
import { ChecklistEditor } from "@/components/checklists/ChecklistEditor";
import { DEFAULT_CHECKLIST_TEMPLATES } from "@/lib/checklists";

export function generateStaticParams() {
  return DEFAULT_CHECKLIST_TEMPLATES.map((template) => ({ id: template.id }));
}

type Props = {
  params: Promise<{ id: string }>;
};

export default async function ChecklistDetailRoute({ params }: Props) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ChecklistEditor templateId={id} />
    </Suspense>
  );
}
