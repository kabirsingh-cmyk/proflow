import { Suspense } from "react";
import { redirect } from "next/navigation";
import { scheduleRedirect } from "@/lib/jobs-page";

async function ScheduleRedirect({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  redirect(scheduleRedirect(await searchParams));
  return null;
}

export default function ScheduleRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ScheduleRedirect searchParams={searchParams} />
    </Suspense>
  );
}
