import { Suspense } from "react";
import { redirect } from "next/navigation";
import { dispatchRedirect } from "@/lib/jobs-page";

/**
 * Legacy deep link: Dispatch lives on Jobs → view=dispatch.
 */
async function DispatchRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(dispatchRedirect(await searchParams));
  return null;
}

export default function DispatchRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <DispatchRedirect searchParams={searchParams} />
    </Suspense>
  );
}
