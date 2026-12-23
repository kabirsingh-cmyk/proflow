import { redirect } from "next/navigation";

/** Job records live under Jobs. Old schedule visit links still open. */
export default async function ScheduleJobRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/jobs/${id}`);
}
