"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Old Insights addresses land on Dashboard's Insights tab and keep the query and hash. */
export function InsightsRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (!params.has("tab")) params.set("tab", "insights");
    router.replace(`/?${params.toString()}${window.location.hash}`);
  }, [router, searchParams]);

  return <p className="body-copy">Opening Dashboard…</p>;
}
