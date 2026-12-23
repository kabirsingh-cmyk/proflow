"use client";

import { useEffect, useState } from "react";
import { isOfficeOrAbove } from "@/lib/permissions";
import { smsFailureLabel } from "@/lib/twilio/delivery-display";
import { useMembershipRole } from "@/components/auth/RoleGate";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type Failure = {
  id: string;
  kind: string;
  errorCode: string | null;
  updatedAt: string;
};

type Props = {
  entityType: "job" | "invoice";
  entityId: string;
};

function formatFailedAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Office-only list of texts the carrier failed after Twilio accepted the send.
 */
export function SmsDeliveryFailures({ entityType, entityId }: Props) {
  const role = useMembershipRole();
  const office = isOfficeOrAbove(role);
  const [failures, setFailures] = useState<Failure[] | null>(null);
  if (!office && failures !== null) {
    setFailures(null);
  }

  useEffect(() => {
    if (!office) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const orgId = getWorkspaceState().orgId;
      if (!orgId || !entityId) {
        if (!cancelled) setFailures([]);
        return;
      }
      const params = new URLSearchParams({
        organizationId: orgId,
        entityType,
        entityId,
      });
      try {
        const res = await fetch(`/api/sms/deliveries?${params.toString()}`);
        const json = (await res.json()) as {
          ok?: boolean;
          failures?: Failure[];
        };
        if (cancelled) return;
        if (!res.ok || !json.ok) {
          setFailures([]);
          return;
        }
        setFailures(Array.isArray(json.failures) ? json.failures : []);
      } catch {
        if (!cancelled) setFailures([]);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 15000);
    const unsub = subscribeWorkspace(() => {
      void load();
    });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unsub();
    };
  }, [office, entityType, entityId]);

  if (!office || !failures || failures.length === 0) return null;

  return (
    <section
      className="panel settings-panel sms-delivery-failures"
      aria-label="Failed texts"
    >
      <h2 className="panel-title">Failed texts</h2>
      <p className="field-hint">
        The carrier did not deliver these texts. The customer may not have
        received them.
      </p>
      <ul className="quote-activity-list quote-send-list">
        {failures.map((failure) => (
          <li key={failure.id}>
            <strong>{smsFailureLabel(failure.kind, failure.errorCode)}</strong>
            <span>{formatFailedAt(failure.updatedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
