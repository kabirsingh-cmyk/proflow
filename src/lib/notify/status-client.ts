"use client";

import { useEffect, useState } from "react";

export type NotifyClientProviderStatus = {
  resend: {
    keyPresent: boolean;
    fromPresent: boolean;
    configured: boolean;
    active: boolean;
  };
  twilio: {
    configured: boolean;
    active: boolean;
  };
  mock: {
    configured: boolean;
    active: boolean;
  };
};

const DEFAULT_STATUS: NotifyClientProviderStatus = {
  resend: {
    keyPresent: false,
    fromPresent: false,
    configured: false,
    active: false,
  },
  twilio: { configured: false, active: false },
  mock: { configured: true, active: true },
};

let cached: NotifyClientProviderStatus | null = null;
let inflight: Promise<NotifyClientProviderStatus> | null = null;

export async function fetchNotifyProviderStatus(
  force = false,
): Promise<NotifyClientProviderStatus> {
  if (!force && cached) return cached;
  if (!force && inflight) return inflight;

  inflight = (async () => {
    try {
      const response = await fetch("/api/notify/status", { method: "GET" });
      if (!response.ok) return cached ?? DEFAULT_STATUS;
      const data = (await response.json()) as Partial<NotifyClientProviderStatus> & {
        ok?: boolean;
      };
      const next: NotifyClientProviderStatus = {
        resend: {
          keyPresent: Boolean(data.resend?.keyPresent),
          fromPresent: Boolean(data.resend?.fromPresent),
          configured: Boolean(data.resend?.configured),
          active: Boolean(data.resend?.active),
        },
        twilio: {
          configured: Boolean(data.twilio?.configured),
          active: Boolean(data.twilio?.active),
        },
        mock: {
          configured: true,
          active: Boolean(data.mock?.active ?? !data.resend?.keyPresent),
        },
      };
      cached = next;
      return next;
    } catch {
      return cached ?? DEFAULT_STATUS;
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Office UI: Resend Send email is enabled only when fully configured. */
export function useNotifyProviderStatus(): {
  status: NotifyClientProviderStatus;
  loading: boolean;
  resendReady: boolean;
  refresh: () => void;
} {
  const [status, setStatus] = useState<NotifyClientProviderStatus>(
    cached ?? DEFAULT_STATUS,
  );
  const [loading, setLoading] = useState(!cached);

  useEffect(() => {
    let cancelled = false;
    setLoading(!cached);
    void fetchNotifyProviderStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return {
    status,
    loading,
    resendReady: status.resend.configured,
    refresh: () => {
      setLoading(true);
      void fetchNotifyProviderStatus(true).then((next) => {
        setStatus(next);
        setLoading(false);
      });
    },
  };
}
