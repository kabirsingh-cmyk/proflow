import { Suspense } from "react";
import { redirect } from "next/navigation";
import { HomeDashboard } from "@/components/home/HomeDashboard";
import { homeBoardRedirect } from "@/lib/jobs-page";

async function HomeRoute({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const next = homeBoardRedirect(await searchParams);
  if (next) redirect(next);
  return <HomeDashboard />;
}

export default function Home({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <HomeRoute searchParams={searchParams} />
    </Suspense>
  );
}
