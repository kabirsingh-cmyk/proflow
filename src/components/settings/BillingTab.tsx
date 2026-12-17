"use client";

import { useEffect, useState, useTransition } from "react";
import { SectionCard, Toast } from "@/components/settings/ui";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";
import { getWorkspaceState } from "@/lib/workspace/store";

type PlanCard = {
  id: string;
  name: string;
  monthlyUsd: number;
  includedUsers: number;
  summary: string;
  priceConfigured: boolean;
};

type BillingStatus = {
  status: string;
  plan: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  hasCustomer: boolean;
  plans: PlanCard[];
  missingEnv: string[];
  stripeConfigured: boolean;
  error?: string;
};

function orgHeaders(): Record<string, string> {
  const orgId = getWorkspaceState().orgId;
  return orgId ? { [STRIPE_ORG_HEADER]: orgId } : {};
}

function statusLabel(status: string): string {
  switch (status) {
    case "active":
      return "Active";
    case "trialing":
      return "Trialing";
    case "past_due":
      return "Past due";
    case "canceled":
      return "Canceled";
    case "unpaid":
      return "Unpaid";
    case "incomplete":
      return "Incomplete";
    case "paused":
      return "Paused";
    default:
      return "Not subscribed";
  }
}

export function BillingTab() {
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const billingReturn =
      params.get("billing") || sessionStorage.getItem("jobsflow-billing-return");
    if (params.get("billing")) {
      sessionStorage.setItem("jobsflow-billing-return", params.get("billing") || "");
      params.delete("billing");
      const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}#billing`;
      window.history.replaceState({}, "", next);
    }
    const toastTimer = window.setTimeout(() => {
      if (billingReturn === "success") {
        setToast("Subscription checkout finished. Status updates when Stripe confirms payment.");
      } else if (billingReturn === "cancel") {
        setToast("Checkout canceled. No subscription change was saved.");
      } else if (billingReturn === "required") {
        setToast("This workspace needs an active subscription.");
      }
      if (billingReturn) sessionStorage.removeItem("jobsflow-billing-return");
    }, 0);

    void fetch("/api/billing/status", { headers: orgHeaders() })
      .then(async (response) => {
        const body = (await response.json()) as BillingStatus & { ok?: boolean };
        if (cancelled) return;
        if (!response.ok || body.ok === false) {
          setError(body.error || "Could not load billing.");
          return;
        }
        setBilling(body);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load billing.");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(toastTimer);
    };
  }, []);

  function subscribe(planId: string) {
    startTransition(async () => {
      setError(null);
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", ...orgHeaders() },
        body: JSON.stringify({ plan: planId, orgId: getWorkspaceState().orgId }),
      });
      const body = (await response.json()) as { ok?: boolean; url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error || "Could not start checkout.");
        return;
      }
      window.location.href = body.url;
    });
  }

  function manageBilling() {
    startTransition(async () => {
      setError(null);
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "content-type": "application/json", ...orgHeaders() },
        body: JSON.stringify({ orgId: getWorkspaceState().orgId }),
      });
      const body = (await response.json()) as { ok?: boolean; url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error || "Could not open the billing portal.");
        return;
      }
      window.location.href = body.url;
    });
  }

  const subscribed =
    billing?.status === "active" ||
    billing?.status === "trialing" ||
    billing?.status === "past_due";

  return (
    <div id="billing">
      {toast ? <Toast>{toast}</Toast> : null}
      <SectionCard
        title="Plan & billing"
        description="Jobsflow subscription for this workspace. Billed monthly on the Jobsflow Stripe account, separate from customer card payments."
        actions={
          billing?.hasCustomer ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={manageBilling}
            >
              Manage billing
            </button>
          ) : null
        }
      >
        {error ? <p className="field-hint">{error}</p> : null}
        {billing ? (
          <p>
            Status: <strong>{statusLabel(billing.status)}</strong>
            {billing.plan ? ` · ${billing.plan}` : ""}
            {billing.cancelAtPeriodEnd ? " · cancels at period end" : ""}
            {billing.currentPeriodEnd
              ? ` · renews ${new Date(billing.currentPeriodEnd).toLocaleDateString()}`
              : ""}
          </p>
        ) : (
          <p>Loading billing…</p>
        )}
        {billing && !billing.stripeConfigured ? (
          <p className="field-hint">Stripe is not configured in this environment.</p>
        ) : null}
        {billing && billing.missingEnv.length > 0 ? (
          <p className="field-hint">
            Price IDs are not set yet: {billing.missingEnv.join(", ")}.
          </p>
        ) : null}
        <p className="field-hint">
          Month-to-month, flat per workspace, no trial. Prices match Jobber’s
          no-commitment monthly list: Core $49, Connect $139, Grow $199, Plus $499.
        </p>
        <div>
          {(billing?.plans ?? []).map((plan) => {
            const current = billing?.plan === plan.id && subscribed;
            return (
              <article key={plan.id} className="panel settings-panel">
                <div className="panel-head panel-head-spread">
                  <div>
                    <h3>{plan.name}</h3>
                    <p>
                      ${plan.monthlyUsd}/mo · {plan.includedUsers} user
                      {plan.includedUsers === 1 ? "" : "s"} included
                    </p>
                    <p className="field-hint">{plan.summary}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={pending || current || !plan.priceConfigured}
                    onClick={() =>
                      subscribed ? manageBilling() : subscribe(plan.id)
                    }
                  >
                    {current
                      ? "Current plan"
                      : subscribed
                        ? "Upgrade"
                        : "Subscribe"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}
