"use client";

import { useState, useTransition } from "react";
import {
  Field,
  SectionCard,
  SelectInput,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import {
  saveSettings,
  type PaymentTerms,
  type TipMode,
  type WorkspaceSettings,
} from "@/lib/settings";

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
  askGoogleReview: boolean;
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
    askGoogleReview: settings.askGoogleReview,
  };
}

export function PaymentsTab({ settings }: { settings: WorkspaceSettings }) {
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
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

  return (
    <div className="tab-stack">
      {toast ? <Toast>{toast}</Toast> : null}

      <SectionCard
        id="billing-settings"
        title="Billing settings"
        description="See all the ways you can get paid — cards and payment apps."
      >
        <p className="body-copy">
          Payment settings are owner/admin surfaces in ProBase. Thin stubs here
          keep parity while Stripe Connect and ledger ship with Money.
        </p>
      </SectionCard>

      <SectionCard
        id="stripe"
        title="Credit Card Processing via Stripe"
        description="Accept credit and debit cards, save customer payment methods securely, and get paid directly to your bank account."
      >
        {settings.stripeConnected ? (
          <div className="status-banner is-good">
            Stripe connected · payouts to your bank
          </div>
        ) : (
          <div className="status-banner">Not connected</div>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            saveSettings({ stripeConnected: !settings.stripeConnected });
            flash(
              settings.stripeConnected
                ? "Stripe disconnected (stub)"
                : "Stripe connected (stub) — real Connect onboarding later",
            );
          }}
        >
          {settings.stripeConnected ? "Disconnect Stripe" : "Connect with Stripe"}
        </button>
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
            placeholder="@greenlinecrew"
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
            placeholder="$Greenline"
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
            placeholder="paypal.me/greenlinecrew"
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
        <ToggleRow
          label="Ask happy customers for a Google review"
          description="After a 5-star rating, customers see a Leave a Google review button. Needs a connected Google Business Profile."
          checked={invoice.askGoogleReview}
          onChange={(askGoogleReview) => patchInvoice({ askGoogleReview })}
        />
        <p className="field-hint">
          Connect the listing on{" "}
          <a className="text-link" href="/profile#integrations">
            Integrations
          </a>
          .
        </p>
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
