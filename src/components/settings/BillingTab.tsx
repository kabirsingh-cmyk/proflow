"use client";

import { useEffect, useState, useTransition } from "react";
import { SectionCard, Toast } from "@/components/settings/ui";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";
import { getWorkspaceState } from "@/lib/workspace/store";

type PlanCard = {
  id: string;
  name: string;
  monthlyUsd: number;
  annualUsd: number;
  includedUsers: number;
  summary: string;
  monthlyConfigured: boolean;
  annualConfigured: boolean;
};

type BillingStatus = {
  status: string;
  plan: string | null;
  interval: "monthly" | "annual" | null;
  userCount: number;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  hasCustomer: boolean;
  extraUserMonthlyUsd: number;
  extraUserAnnualUsd: number;
  plans: PlanCard[];
  missingLookupKeys: string[];
  stripeConfigured: boolean;
  error?: string;
};

function orgHeaders(): Record<string, string> {
  const orgId = getWorkspaceState().orgId;
  return orgId ? { [STRIPE_ORG_HEADER]: orgId } : {};
}

function money(amount: number): string {
  return amount.toLocaleString("en-US");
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
    case "expired":
      return "Trial ended";
    case "unpaid":
      return "Unpaid";
    case "incomplete":
      return "Incomplete";
    case "paused":
      return "Paused";
    default:
      return "Trial";
  }
}

export function BillingTab() {
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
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
        setToast("This workspace is read-only until a plan is active.");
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
        if (body.interval === "annual" || body.interval === "monthly") {
          setInterval(body.interval);
        }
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
        body: JSON.stringify({
          plan: planId,
          interval,
          orgId: getWorkspaceState().orgId,
        }),
      });
      const body = (await response.json()) as { ok?: boolean; url?: string; error?: string };
      if (!response.ok || !body.url) {
        setError(body.error || "Could not start checkout.");
        return;
      }
      window.location.href = body.url;
    });
  }

  async function reloadBilling() {
    const response = await fetch("/api/billing/status", { headers: orgHeaders() });
    const body = (await response.json()) as BillingStatus & { ok?: boolean };
    if (!response.ok || body.ok === false) {
      setError(body.error || "Could not load billing.");
      return;
    }
    setBilling(body);
    if (body.interval === "annual" || body.interval === "monthly") {
      setInterval(body.interval);
    }
  }

  function changePlan(planId: string) {
    startTransition(async () => {
      setError(null);
      const response = await fetch("/api/billing/change-plan", {
        method: "POST",
        headers: { "content-type": "application/json", ...orgHeaders() },
        body: JSON.stringify({
          plan: planId,
          interval,
          orgId: getWorkspaceState().orgId,
        }),
      });
      const body = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || body.ok === false) {
        setError(body.error || "Could not change the plan.");
        return;
      }
      setToast("Plan updated.");
      await reloadBilling();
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
  const hasStripeSubscription = Boolean(billing?.hasCustomer && subscribed && billing.plan);

  const extraUsd =
    interval === "annual"
      ? billing?.extraUserAnnualUsd ?? 348
      : billing?.extraUserMonthlyUsd ?? 29;

  return (
    <div id="billing">
      {toast ? <Toast>{toast}</Toast> : null}
      <SectionCard
        title="Plan & billing"
        description="Jobsflow subscription for this workspace. Billed on the Jobsflow Stripe account, separate from customer card payments."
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
            Plan: <strong>{billing.plan ?? "Trial"}</strong>
            {" · "}
            Status: <strong>{statusLabel(billing.status)}</strong>
            {billing.interval ? ` · ${billing.interval}` : ""}
            {` · ${billing.userCount} user${billing.userCount === 1 ? "" : "s"}`}
            {billing.cancelAtPeriodEnd ? " · cancels at period end" : ""}
            {billing.currentPeriodEnd
              ? ` · renews ${new Date(billing.currentPeriodEnd).toLocaleDateString()}`
              : ""}
            {billing.status === "trialing" && billing.trialEndsAt
              ? ` · trial ends ${new Date(billing.trialEndsAt).toLocaleDateString()}`
              : ""}
          </p>
        ) : (
          <p>Loading billing…</p>
        )}
        {billing && !billing.stripeConfigured ? (
          <p className="field-hint">Stripe is not configured in this environment.</p>
        ) : null}
        {billing && billing.missingLookupKeys.length > 0 ? (
          <p className="field-hint">
            {billing.missingLookupKeys[0] === "Could not load Stripe prices"
              ? "Could not load Stripe prices."
              : `Stripe prices are missing lookup keys: ${billing.missingLookupKeys.join(", ")}.`}
          </p>
        ) : null}
        <p className="field-hint">
          14-day trial, no card required. Each plan includes 1 user. Extra users are $
          {extraUsd}
          {interval === "annual" ? "/yr" : "/mo"} and use the extra-user price that
          matches the plan interval. Change the plan here. Manage billing opens the
          Stripe portal for canceling, cards, and invoices.
        </p>
        <div className="integration-actions" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={interval === "monthly" ? "btn btn-primary" : "btn btn-ghost"}
            onClick={() => setInterval("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            className={interval === "annual" ? "btn btn-primary" : "btn btn-ghost"}
            onClick={() => setInterval("annual")}
          >
            Annual
          </button>
        </div>
        <div>
          {(billing?.plans ?? []).map((plan) => {
            const current =
              billing?.plan === plan.id &&
              billing.interval === interval &&
              subscribed &&
              Boolean(billing.plan);
            const priceConfigured =
              interval === "annual" ? plan.annualConfigured : plan.monthlyConfigured;
            const amount = interval === "annual" ? plan.annualUsd : plan.monthlyUsd;
            return (
              <article key={plan.id} className="panel settings-panel">
                <div className="panel-head panel-head-spread">
                  <div>
                    <h3>{plan.name}</h3>
                    <p>
                      ${money(amount)}
                      {interval === "annual" ? "/yr" : "/mo"} · {plan.includedUsers} user
                      included
                    </p>
                    <p className="field-hint">{plan.summary}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={pending || current || !priceConfigured}
                    onClick={() =>
                      hasStripeSubscription ? changePlan(plan.id) : subscribe(plan.id)
                    }
                  >
                    {current
                      ? "Current plan"
                      : hasStripeSubscription
                        ? "Change plan"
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
