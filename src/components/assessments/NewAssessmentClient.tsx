"use client";

import { useSearchParams } from "next/navigation";
import { AssessmentWizard } from "@/components/assessments/AssessmentWizard";

export function NewAssessmentClient() {
  const searchParams = useSearchParams();
  const date = searchParams.get("date") || undefined;
  return <AssessmentWizard defaultDate={date || undefined} />;
}
