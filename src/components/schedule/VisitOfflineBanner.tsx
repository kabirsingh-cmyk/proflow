"use client";

import { useEffect, useState } from "react";
import type { Job } from "@/lib/schedule";
import {
  jobHasOfflineConflict,
  readVisitOfflineRecord,
  VISIT_OFFLINE_EVENT,
} from "@/lib/visit-offline";
import { workspaceDropRefusedVisit } from "@/lib/workspace/store";

export function VisitOfflineBanner({ job }: { job: Job }) {
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    function refresh() {
      const record = readVisitOfflineRecord(job.id);
      setPending(Boolean(record?.pending));
      setConflict(Boolean(record?.conflict) || jobHasOfflineConflict(job));
      setRefused(Boolean(record?.refused));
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

  if (!pending && !conflict && !refused) return null;

  return (
    <div className="visit-offline-banner" role="status">
      {refused ? (
        <>
          <p>This visit is assigned to someone else now. Call the office.</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              if (!window.confirm("Remove this copy from the phone?")) return;
              void workspaceDropRefusedVisit(job.id);
            }}
          >
            Remove the copy
          </button>
        </>
      ) : conflict ? (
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
