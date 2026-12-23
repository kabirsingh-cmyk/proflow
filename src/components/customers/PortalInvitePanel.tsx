"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import {
  deliverPortalInvite,
  linkCustomerPortalAuthUser,
  markPortalInviteDrafted,
  portalAccessLabel,
  portalAccessStatus,
  portalDeepLink,
  unlinkCustomerPortalAuthUser,
} from "@/lib/portal-invite";
import { displayName, type Customer } from "@/lib/customers";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import { getSettingsSnapshot } from "@/lib/settings";
import { getWorkspaceState } from "@/lib/workspace/store";

type PortalInvitePanelProps = {
  customer: Customer;
  compact?: boolean;
  onToast?: (message: string) => void;
  onCustomerChange?: (customer: Customer) => void;
};

export function PortalInvitePanel({
  customer,
  compact = false,
  onToast,
  onCustomerChange,
}: PortalInvitePanelProps) {
  const origin = useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin,
    () => "",
  );
  const [authUserInput, setAuthUserInput] = useState(
    customer.authUserId ?? "",
  );
  const [authUserSyncKey, setAuthUserSyncKey] = useState(
    `${customer.id}:${customer.authUserId ?? ""}`,
  );
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const { resendReady, status: notifyStatus, loading: notifyLoading } =
    useNotifyProviderStatus();
  const workspace = getWorkspaceState();
  const settings = getSettingsSnapshot();
  const businessName =
    settings.businessName || workspace.orgName || "Your business";

  const nextAuthUserSyncKey = `${customer.id}:${customer.authUserId ?? ""}`;
  if (nextAuthUserSyncKey !== authUserSyncKey) {
    setAuthUserSyncKey(nextAuthUserSyncKey);
    setAuthUserInput(customer.authUserId ?? "");
  }

  const loginLink = useMemo(
    () => (origin ? portalDeepLink(origin, "login_next") : ""),
    [origin],
  );
  const portalLink = useMemo(
    () => (origin ? portalDeepLink(origin, "portal") : ""),
    [origin],
  );
  const status = portalAccessStatus(customer);

  function flash(message: string) {
    onToast?.(message);
  }

  function onCopy(kind: "login_next" | "portal") {
    const url = kind === "login_next" ? loginLink : portalLink;
    if (!url) return;
    startTransition(() => {
      void deliverPortalInvite({
        channel: "copy",
        customer,
        portalUrl: url,
        businessName,
      }).then((result) => {
        if (result.ok) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
          const next = markPortalInviteDrafted(customer);
          onCustomerChange?.(next);
        }
        flash(result.message);
      });
    });
  }

  function onMailto() {
    startTransition(() => {
      void deliverPortalInvite({
        channel: "mailto",
        customer,
        portalUrl: loginLink || portalLink,
        businessName,
      }).then((result) => {
        if (result.mailtoHref) {
          window.location.href = result.mailtoHref;
          const next = markPortalInviteDrafted(customer);
          onCustomerChange?.(next);
        }
        flash(result.message);
      });
    });
  }

  function onSendEmail() {
    if (!resendReady) {
      flash(
        notifyStatus.resend.keyPresent
          ? "Resend key is set but RESEND_FROM_EMAIL is missing"
          : "Resend is not configured — use Email draft for now",
      );
      return;
    }
    startTransition(() => {
      void deliverPortalInvite({
        channel: "email",
        customer,
        portalUrl: loginLink || portalLink,
        businessName,
      }).then((result) => {
        if (result.ok) {
          const next = markPortalInviteDrafted(customer);
          onCustomerChange?.(next);
        }
        flash(result.message);
      });
    });
  }

  function onLinkCurrentUser() {
    if (!workspace.userId) {
      flash("Sign in to link a portal user");
      return;
    }
    startTransition(() => {
      void linkCustomerPortalAuthUser(customer.id, workspace.userId).then(
        (result) => {
          if (result.customer) {
            setAuthUserInput(result.customer.authUserId ?? "");
            onCustomerChange?.(result.customer);
            flash(`Linked ${displayName(result.customer)} to this signed-in user`);
          } else {
            flash(result.error || "Could not link portal user");
          }
        },
      );
    });
  }

  function onSaveAuthUser() {
    const raw = authUserInput.trim();
    startTransition(() => {
      void linkCustomerPortalAuthUser(customer.id, raw || null).then(
        (result) => {
          if (result.customer) {
            onCustomerChange?.(result.customer);
            flash(
              raw
                ? "Portal auth user linked"
                : "Portal auth user cleared",
            );
          } else {
            flash(result.error || "Could not update portal link");
          }
        },
      );
    });
  }

  function onUnlink() {
    startTransition(() => {
      void unlinkCustomerPortalAuthUser(customer.id).then((result) => {
        if (result.customer) {
          setAuthUserInput("");
          onCustomerChange?.(result.customer);
          flash("Portal link cleared");
        } else {
          flash(result.error || "Could not unlink");
        }
      });
    });
  }

  return (
    <div
      className={`portal-invite${compact ? " portal-invite-compact" : ""}`}
      data-customer-id={customer.id}
    >
      <div className="portal-invite-head">
        <div>
          <p className="portal-invite-kicker">Customer portal · office</p>
          <h3 className="portal-invite-title">
            {compact ? "Portal access" : "Invite to customer portal"}
          </h3>
          <p className="portal-invite-copy">
            Customers sign in at the portal link below — this is not the staff
            preview picker. Status:{" "}
            <strong>{portalAccessLabel(status)}</strong>
            {customer.authUserId
              ? ` · auth ${customer.authUserId.slice(0, 8)}…`
              : customer.email
                ? ` · send to ${customer.email}`
                : " · add an email to draft an invite"}
            .
          </p>
        </div>
        <span className={`portal-invite-status status-${status}`}>
          {portalAccessLabel(status)}
        </span>
      </div>

      <ol className="portal-invite-steps">
        <li>Copy the login link (or open a mail draft).</li>
        <li>Customer creates / signs into an account with their email.</li>
        <li>
          Link their auth user id here (or use “Link this signed-in user” while
          testing).
        </li>
      </ol>

      <label className="field">
        <span className="field-label">Login deep link</span>
        <input
          className="field-control"
          readOnly
          value={loginLink}
          placeholder="Loading…"
          onFocus={(event) => event.currentTarget.select()}
        />
        <span className="field-hint">
          `/login?next=/portal` — preferred for customers who are not signed in
          yet.
        </span>
      </label>

      <label className="field">
        <span className="field-label">Direct portal URL</span>
        <input
          className="field-control"
          readOnly
          value={portalLink}
          placeholder="Loading…"
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>

      <div className="portal-invite-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending || !loginLink}
          onClick={() => onCopy("login_next")}
        >
          {copied ? "Copied" : "Copy login link"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending || !portalLink}
          onClick={() => onCopy("portal")}
        >
          Copy /portal
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending || !customer.email.trim() || !loginLink}
          onClick={onMailto}
        >
          Email draft
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={
            pending ||
            notifyLoading ||
            !resendReady ||
            !customer.email.trim() ||
            !loginLink
          }
          title={
            resendReady
              ? "Send portal invite via Resend"
              : notifyStatus.resend.keyPresent
                ? "Set RESEND_FROM_EMAIL to enable Send email"
                : "Configure Resend to enable Send email"
          }
          onClick={onSendEmail}
        >
          {resendReady ? "Send email" : "Send email (Resend)"}
        </button>
      </div>

      <div className="portal-invite-link-block">
        <label className="field">
          <span className="field-label">Auth user id</span>
          <input
            className="field-control"
            value={authUserInput}
            onChange={(event) => setAuthUserInput(event.target.value)}
            placeholder="Paste Supabase auth user UUID"
            spellCheck={false}
          />
          <span className="field-hint">
            Sets <code>customers.auth_user_id</code> via{" "}
            <code>link_customer_portal_user</code> (local fallback when offline).
          </span>
        </label>
        <div className="portal-invite-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending}
            onClick={onSaveAuthUser}
          >
            {authUserInput.trim() ? "Save link" : "Clear link"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={pending || !workspace.userId}
            onClick={onLinkCurrentUser}
          >
            Link this signed-in user
          </button>
          {customer.authUserId ? (
            <button
              type="button"
              className="btn btn-ghost danger-text"
              disabled={pending}
              onClick={onUnlink}
            >
              Unlink
            </button>
          ) : null}
        </div>
      </div>

      <p className="portal-invite-fineprint">
        Staff preview stays on{" "}
        <Link href={`/portal?as=${customer.id}`} className="text-link">
          Preview as {displayName(customer)}
        </Link>
        .{" "}
        {resendReady
          ? "Send email uses live Resend. Twilio SMS invites stay parked."
          : "Send email enables when Resend is configured. Twilio SMS invites stay parked."}
      </p>
    </div>
  );
}
