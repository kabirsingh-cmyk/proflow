"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useSyncExternalStore } from "react";
import {
  Field,
  SectionCard,
  SelectInput,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import { useMembershipRole } from "@/components/auth/RoleGate";
import { STRIPE_ORG_HEADER } from "@/lib/stripe/constants";
import type { StripeConnectionMeta } from "@/lib/stripe/types";
import {
  saveSettings,
  type PaymentTerms,
  type TipMode,
  type WorkspaceSettings,
} from "@/lib/settings";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

type InvoiceFields = {
  paymentTerms: PaymentTerms;
  customDueDays: number;
  nextInvoiceNumber: number;
  lateFeeEnabled: boolean;
  lateFeePercent: number;
  lateFeeGraceDays: number;
  showOverdueToCustomers: boolean;
  requireRatingBeforePay: boolean;
  tipMode: TipMode;
};

function invoiceFromSettings(settings: WorkspaceSettings): InvoiceFields {
  return {
    paymentTerms: settings.paymentTerms,
    customDueDays: settings.customDueDays,
    nextInvoiceNumber: settings.nextInvoiceNumber,
    lateFeeEnabled: settings.lateFeeEnabled,
    lateFeePercent: settings.lateFeePercent,
    lateFeeGraceDays: settings.lateFeeGraceDays,
    showOverdueToCustomers: settings.showOverdueToCustomers,
    requireRatingBeforePay: settings.requireRatingBeforePay,
    tipMode: settings.tipMode,
  };
}

function orgHeaders(extra?: Record<string, string>): Record<string, string> {
  const orgId = getWorkspaceState().orgId;
  return { ...(orgId ? { [STRIPE_ORG_HEADER]: orgId } : {}), ...(extra || {}) };
}

type StripeStatusResponse = StripeConnectionMeta & {
  ok?: boolean;
  error?: string;
  missingEnv?: string[];
};

export function PaymentsTab({ settings }: { settings: WorkspaceSettings }) {
  const role = useMembershipRole();
  const canManageStripe = role !== "office";
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [stripePending, startStripe] = useTransition();
  const [stripe, setStripe] = useState<StripeConnectionMeta | null>(null);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [venmoDraft, setVenmoDraft] = useState<{
    enabled: boolean;
    username: string;
  } | null>(null);
  const venmo = venmoDraft ?? {
    enabled: settings.venmoEnabled,
    username: settings.venmoUsername,
  };
  const [cashAppDraft, setCashAppDraft] = useState<{
    enabled: boolean;
    tag: string;
  } | null>(null);
  const cashApp = cashAppDraft ?? {
    enabled: settings.cashAppEnabled,
    tag: settings.cashAppTag,
  };
  const [paypalDraft, setPaypalDraft] = useState<{
    enabled: boolean;
    handle: string;
  } | null>(null);
  const paypal = paypalDraft ?? {
    enabled: settings.paypalEnabled,
    handle: settings.paypalHandle,
  };
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceFields | null>(null);
  const invoice = invoiceDraft ?? invoiceFromSettings(settings);

  const orgId = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().orgId,
    () => null,
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function cleanHandle(value: string, prefix: string) {
    return value.trim().replace(new RegExp(`^\\${prefix}`), "");
  }

  function patchInvoice(patch: Partial<InvoiceFields>) {
    setInvoiceDraft((d) => ({ ...(d ?? invoiceFromSettings(settings)), ...patch }));
  }

  const refreshStripe = useCallback(() => {
    startStripe(async () => {
      setStripeError(null);
      try {
        const res = await fetch("/api/integrations/stripe/status", {
          cache: "no-store",
          headers: orgHeaders(),
        });
        const json = (await res.json()) as StripeStatusResponse;
        if (!res.ok) {
          setStripeError(json.error || "Could not read Stripe status");
          return;
        }
        setStripe(json);
      } catch {
        setStripeError("Could not read Stripe status");
      }
    });
  }, []);

  useEffect(() => {
    refreshStripe();
  }, [orgId, refreshStripe]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const stripeParam = params.get("stripe");
    if (!stripeParam) return;
    const message =
      stripeParam === "connected"
        ? "Stripe connected — card payments are live."
        : stripeParam === "pending"
          ? "Stripe setup saved — finish any remaining items Stripe still needs."
          : stripeParam === "refresh"
            ? "Stripe setup link expired — opening a new one."
            : stripeParam === "error"
              ? params.get("reason") || "Stripe connect did not finish."
              : null;
    if (message) {
      window.setTimeout(() => flash(message), 0);
    }
    if (stripeParam === "refresh") {
      const refresh = new URL("/api/integrations/stripe/refresh", window.location.origin);
      const activeOrg = getWorkspaceState().orgId;
      if (activeOrg) refresh.searchParams.set("org", activeOrg);
      window.location.replace(`${refresh.pathname}${refresh.search}`);
      return;
    }
    refreshStripe();
    params.delete("stripe");
    params.delete("reason");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", next);
    // Intentionally once on mount for return-from-Stripe query params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function connectStripe() {
    startStripe(async () => {
      setStripeError(null);
      try {
        const res = await fetch("/api/integrations/stripe/connect", {
          method: "POST",
          headers: orgHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ orgId }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          url?: string;
          error?: string;
          missingEnv?: string[];
        };
        if (!res.ok || !json.url) {
          setStripeError(
            json.error ||
              (json.missingEnv?.length
                ? `Missing env: ${json.missingEnv.join(", ")}`
                : "Could not start Stripe Connect"),
          );
          return;
        }
        window.location.href = json.url;
      } catch {
        setStripeError("Could not start Stripe Connect");
      }
    });
  }

  function disconnectStripe() {
    startStripe(async () => {
      setStripeError(null);
      try {
        const res = await fetch("/api/integrations/stripe/disconnect", {
          method: "POST",
          headers: orgHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ orgId }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok) {
          setStripeError(json.error || "Could not disconnect Stripe");
          return;
        }
        flash("Stripe disconnected from Jobsflow.");
        refreshStripe();
      } catch {
        setStripeError("Could not disconnect Stripe");
      }
    });
  }

  const stripeStatus = stripe?.status ?? "not_connected";
  const stripeBanner =
    stripeStatus === "active"
      ? "is-good"
      : stripeStatus === "restricted"
        ? "is-warn"
        : "";

  return (
    <div className="tab-stack">
      {toast ? <Toast>{toast}</Toast> : null}

      <SectionCard
        id="billing-settings"
        title="Billing settings"
        description="See all the ways you can get paid — cards and payment apps."
      >
        <p className="body-copy">
          Card payments use Stripe Connect. Venmo, Cash App, and PayPal stay
          separate rails — turn them on only when you have a real handle to show
          customers.
        </p>
      </SectionCard>

      <SectionCard
        id="stripe"
        title="Credit Card Processing via Stripe"
        description="Accept credit and debit cards. Customers pay unpaid invoices in Client Hub through Stripe Checkout. Money goes to your connected Stripe account."
      >
        {!stripe && !stripeError ? (
          <div className="status-banner">Checking Stripe…</div>
        ) : null}
        {stripeError ? (
          <div className="status-banner" role="status">
            {stripeError}
          </div>
        ) : null}
        {stripe ? (
          <>
            <div className={`status-banner ${stripeBanner}`.trim()} role="status">
              {!stripe.configured
                ? "Stripe platform keys are not in this environment yet"
                : stripeStatus === "active"
                  ? `Stripe connected · card payments live${stripe.testMode ? " (test mode)" : ""}`
                  : stripeStatus === "restricted"
                    ? "Stripe needs more information before customers can pay"
                    : stripeStatus === "pending"
                      ? "Stripe account started — finish setup to accept cards"
                      : "Not connected"}
            </div>
            {stripe.requirementsDue.length > 0 ? (
              <div className="preview-block">
                <p className="link-title">Stripe still needs</p>
                <ul className="body-copy">
                  {stripe.requirementsDue.slice(0, 8).map((item) => (
                    <li key={item}>{item.replace(/_/g, " ")}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {stripe.disabledReason ? (
              <p className="field-hint">{stripe.disabledReason.replace(/_/g, " ")}</p>
            ) : null}
            <div className="integration-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canManageStripe && stripeStatus === "not_connected" ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={stripePending || !stripe.configured}
                  onClick={connectStripe}
                >
                  {stripePending ? "Opening Stripe…" : "Connect with Stripe"}
                </button>
              ) : null}
              {canManageStripe &&
              (stripeStatus === "pending" || stripeStatus === "restricted") ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={stripePending}
                  onClick={connectStripe}
                >
                  {stripePending ? "Opening Stripe…" : "Continue setup"}
                </button>
              ) : null}
              {stripe.connected ? (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={stripePending}
                    onClick={refreshStripe}
                  >
                    Refresh status
                  </button>
                  <a
                    className="btn btn-ghost"
                    href="https://dashboard.stripe.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open Stripe Dashboard
                  </a>
                  {canManageStripe ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={stripePending}
                      onClick={disconnectStripe}
                    >
                      Disconnect
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
            {!canManageStripe ? (
              <p className="field-hint">
                Only an owner or admin can connect or disconnect Stripe.
              </p>
            ) : null}
            {!stripe.configured ? (
              <p className="field-hint">
                Set <code>STRIPE_SECRET_KEY</code> and{" "}
                <code>NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY</code> on Vercel, then
                redeploy.
              </p>
            ) : (
              <p className="field-hint">
                Portal Pay stays hidden until charges are enabled. No fake collect.
              </p>
            )}
          </>
        ) : null}
      </SectionCard>

      <SectionCard
        id="venmo"
        title="Venmo"
        description="Show a Venmo pay block with QR + Pay button on unpaid invoices."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            disabled={isPending}
            onClick={() => {
              startTransition(() => {
                if (venmo.enabled && !venmo.username.trim()) {
                  flash("Enter your Venmo username to enable Venmo payments.");
                  return;
                }
                saveSettings({
                  venmoEnabled: venmo.enabled,
                  venmoUsername: cleanHandle(venmo.username, "@"),
                });
                setVenmoDraft(null);
                flash("Venmo settings updated.");
              });
            }}
          >
            Save
          </button>
        }
      >
        <ToggleRow
          label="Enable Venmo payments"
          checked={venmo.enabled}
          onChange={(enabled) => setVenmoDraft((d) => ({ enabled, username: (d ?? venmo).username }))}
        />
        <Field label="Venmo username" hint="Leading @ is optional.">
          <TextInput
            value={venmo.username}
            placeholder="@edwardshvac"
            onChange={(username) => setVenmoDraft((d) => ({ enabled: (d ?? venmo).enabled, username }))}
          />
        </Field>
        {venmo.enabled && venmo.username ? (
          <div className="preview-block">
            <p className="link-title">Preview — what your customer sees</p>
            <p className="link-sub">
              Pay on Venmo · @{cleanHandle(venmo.username, "@")} · amount due + QR
            </p>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="cashapp"
        title="Cash App"
        description="Show a Cash App pay block on unpaid invoices."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (cashApp.enabled && !cashApp.tag.trim()) {
                flash("Enter your $cashtag to enable Cash App payments.");
                return;
              }
              saveSettings({
                cashAppEnabled: cashApp.enabled,
                cashAppTag: cleanHandle(cashApp.tag, "$"),
              });
              setCashAppDraft(null);
              flash("Cash App settings updated.");
            }}
          >
            Save
          </button>
        }
      >
        <ToggleRow
          label="Enable Cash App payments"
          checked={cashApp.enabled}
          onChange={(enabled) => setCashAppDraft((d) => ({ enabled, tag: (d ?? cashApp).tag }))}
        />
        <Field label="Cash App $cashtag" hint="Leading $ is optional.">
          <TextInput
            value={cashApp.tag}
            placeholder="$EdwardsHVAC"
            onChange={(tag) => setCashAppDraft((d) => ({ enabled: (d ?? cashApp).enabled, tag }))}
          />
        </Field>
        {cashApp.enabled && cashApp.tag ? (
          <div className="preview-block">
            <p className="link-title">Preview — what your customer sees</p>
            <p className="link-sub">
              Pay on Cash App · ${cleanHandle(cashApp.tag, "$")} · amount due + QR
            </p>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="paypal"
        title="PayPal"
        description="Fees are between you and PayPal. Paste a PayPal.Me link or handle."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (paypal.enabled && !paypal.handle.trim()) {
                flash("Enter your PayPal.Me handle to enable PayPal payments.");
                return;
              }
              const handle = paypal.handle
                .trim()
                .replace(/^https?:\/\/(www\.)?paypal\.me\//i, "")
                .replace(/^\//, "");
              saveSettings({
                paypalEnabled: paypal.enabled,
                paypalHandle: handle,
              });
              setPaypalDraft(null);
              flash("PayPal settings updated.");
            }}
          >
            Save
          </button>
        }
      >
        <ToggleRow
          label="Enable PayPal payments"
          checked={paypal.enabled}
          onChange={(enabled) => setPaypalDraft((d) => ({ enabled, handle: (d ?? paypal).handle }))}
        />
        <Field label="PayPal.Me handle">
          <TextInput
            value={paypal.handle}
            placeholder="paypal.me/edwardshvac"
            onChange={(handle) => setPaypalDraft((d) => ({ enabled: (d ?? paypal).enabled, handle }))}
          />
        </Field>
        {paypal.enabled && paypal.handle ? (
          <div className="preview-block">
            <p className="link-title">Preview — what your customer sees</p>
            <p className="link-sub">
              Pay on PayPal · paypal.me/{paypal.handle.replace(/^https?:\/\/(www\.)?paypal\.me\//i, "")}
            </p>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="invoice-settings-payments"
        title="Invoice settings"
        description="Mirrored from Business settings — payment terms, numbering, late fees, ratings, tips."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (
                invoice.paymentTerms === "custom" &&
                (invoice.customDueDays < 1 || invoice.customDueDays > 180)
              ) {
                flash("Custom due days must be between 1 and 180");
                return;
              }
              saveSettings({ ...invoice });
              setInvoiceDraft(null);
              flash("Invoice settings updated.");
            }}
          >
            Save
          </button>
        }
      >
        <div className="fields fields-tight">
          <Field label="Payment terms">
            <SelectInput
              value={invoice.paymentTerms}
              onChange={(value) =>
                patchInvoice({ paymentTerms: value as PaymentTerms })
              }
              options={[
                { value: "upon_receipt", label: "Upon receipt" },
                { value: "net_7", label: "Net 7" },
                { value: "net_15", label: "Net 15" },
                { value: "net_30", label: "Net 30" },
                { value: "custom", label: "Custom" },
              ]}
            />
          </Field>
          {invoice.paymentTerms === "custom" ? (
            <Field label="Custom due days">
              <TextInput
                type="number"
                value={String(invoice.customDueDays)}
                onChange={(value) =>
                  patchInvoice({ customDueDays: Number(value) || 0 })
                }
              />
            </Field>
          ) : null}
          <Field label="Next invoice number">
            <TextInput
              type="number"
              value={String(invoice.nextInvoiceNumber)}
              onChange={(value) =>
                patchInvoice({ nextInvoiceNumber: Number(value) || 1 })
              }
            />
          </Field>
        </div>
        <ToggleRow
          label="Charge a late fee automatically"
          checked={invoice.lateFeeEnabled}
          onChange={(lateFeeEnabled) => patchInvoice({ lateFeeEnabled })}
        />
        {invoice.lateFeeEnabled ? (
          <div className="field-grid-2">
            <Field label="Late fee %">
              <TextInput
                type="number"
                value={String(invoice.lateFeePercent)}
                onChange={(value) =>
                  patchInvoice({ lateFeePercent: Number(value) || 0 })
                }
              />
            </Field>
            <Field label="Days after the due date">
              <TextInput
                type="number"
                value={String(invoice.lateFeeGraceDays)}
                onChange={(value) =>
                  patchInvoice({ lateFeeGraceDays: Number(value) || 0 })
                }
              />
            </Field>
          </div>
        ) : null}
        <ToggleRow
          label="Show overdue status to customers"
          checked={invoice.showOverdueToCustomers}
          onChange={(showOverdueToCustomers) =>
            patchInvoice({ showOverdueToCustomers })
          }
        />
        <ToggleRow
          label="Require service rating before paying"
          checked={invoice.requireRatingBeforePay}
          onChange={(requireRatingBeforePay) =>
            patchInvoice({ requireRatingBeforePay })
          }
        />
        <Field label="Tips">
          <SelectInput
            value={invoice.tipMode}
            onChange={(value) => patchInvoice({ tipMode: value as TipMode })}
            options={[
              { value: "off", label: "Don't ask for a tip" },
              { value: "suggested", label: "Suggested percentages" },
              { value: "custom_only", label: "Custom amount only" },
            ]}
          />
        </Field>
      </SectionCard>
    </div>
  );
}
