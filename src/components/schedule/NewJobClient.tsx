"use client";

import { useSearchParams } from "next/navigation";
import { JobWizard } from "@/components/schedule/JobWizard";

export function NewJobClient() {
  const params = useSearchParams();
  const date = params.get("date") || undefined;
  return <JobWizard defaultDate={date || undefined} />;
}
