"use client";

import { useEffect, useState } from "react";
import type { Job } from "@/lib/schedule";
import {
  jobHasOfflineConflict,
  readVisitOfflineRecord,
  VISIT_OFFLINE_EVENT,
} from "@/lib/visit-offline";

export function VisitOfflineBanner({ job }: { job: Job }) {
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);

  useEffect(() => {
    function refresh() {
      const record = readVisitOfflineRecord(job.id);
      setPending(Boolean(record?.pending));
      setConflict(Boolean(record?.conflict) || jobHasOfflineConflict(job));
    }
    refresh();
    window.addEventListener(VISIT_OFFLINE_EVENT, refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener(VISIT_OFFLINE_EVENT, refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, [job]);

  if (!pending && !conflict) return null;

  return (
    <div className="visit-offline-banner" role="status">
      {conflict ? (
        <p>
          Offline conflict. The tech’s visit and the office copy are both kept.
          Review the crew notes before closing this out.
        </p>
      ) : (
        <p>Saved on this phone. Waiting to sync.</p>
      )}
    </div>
  );
}
