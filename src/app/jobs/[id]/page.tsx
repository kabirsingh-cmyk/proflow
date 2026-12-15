import { redirect } from "next/navigation";

/** Job detail lives under /schedule/[id]; keep /jobs/[id] working as a deep link. */
export default async function JobsIdRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/schedule/${id}`);
}
