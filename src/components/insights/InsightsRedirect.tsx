"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Old Insights addresses land on Dashboard and keep the query and hash. */
export function InsightsRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const query = searchParams.toString();
    const hash = window.location.hash;
    router.replace(`${query ? `/?${query}` : "/"}${hash}`);
  }, [router, searchParams]);

  return <p className="body-copy">Opening Dashboard…</p>;
}
