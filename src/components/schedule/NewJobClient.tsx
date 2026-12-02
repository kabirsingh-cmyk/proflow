"use client";

import { useSearchParams } from "next/navigation";
import { JobForm } from "@/components/schedule/JobForm";

export function NewJobClient() {
  const params = useSearchParams();
  const date = params.get("date") || undefined;
  return <JobForm mode="create" defaultDate={date || undefined} />;
}
