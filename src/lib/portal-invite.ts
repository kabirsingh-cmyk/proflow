/** Office portal invite / link helpers — copy + mailto first; Resend/Twilio later. */

import {
  displayName,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import { linkPortalCustomerLocally } from "@/lib/portal";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { copyTextToClipboard } from "@/lib/team";
import { getWorkspaceState } from "@/lib/workspace/store";

export type PortalAccessStatus = "linked" | "invite_pending" | "not_linked";

export type PortalInviteChannel = "copy" | "mailto" | "email" | "sms";

export type PortalDeepLinkKind = "login_next" | "portal";

/** How the customer signs in — not the staff preview picker. */
export function portalDeepLink(
  origin: string,
  kind: PortalDeepLinkKind = "login_next",
): string {
  const base = origin.replace(/\/$/, "");
  if (kind === "portal") return `${base}/portal`;
  return `${base}/login?next=${encodeURIComponent("/portal")}`;
}

export function portalAccessStatus(customer: Customer): PortalAccessStatus {
  if (customer.authUserId) return "linked";
  if (customer.email.trim()) return "invite_pending";
  return "not_linked";
}

export function portalAccessLabel(status: PortalAccessStatus): string {
  switch (status) {
    case "linked":
      return "Portal linked";
    case "invite_pending":
      return "Invite pending";
    default:
      return "Not linked";
  }
}

/** Prefill a local mail draft — no Resend; opens the office user's mail app. */
export function buildPortalInviteMailto(input: {
  toEmail: string;
  portalUrl: string;
  customerName?: string;
  businessName?: string | null;
}): string {
  const business =
    (input.businessName || "your service provider").trim() ||
    "your service provider";
  const first =
    input.customerName?.trim().split(/\s+/)[0] ||
    input.toEmail.split("@")[0] ||
    "there";
  const subject = `Your customer portal — ${business}`;
  const body = [
    `Hi ${first},`,
    "",
    `${business} invited you to your customer portal — jobs, quotes, and invoices in one place.`,
    "",
    "Sign in here:",
    input.portalUrl,
    "",
    "Use this email address when you create your account so we can match your records.",
    "",
    "— portal invite draft (copy/paste until live email ships)",
  ].join("\n");
  return `mailto:${encodeURIComponent(input.toEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Delivery hook for future Resend (email) / Twilio (sms).
 * Today only copy + mailto are live; email/sms return deferred.
 */
export async function deliverPortalInvite(input: {
  channel: PortalInviteChannel;
  customer: Customer;
  portalUrl: string;
  businessName?: string | null;
}): Promise<{
  ok: boolean;
  deferred: boolean;
  message: string;
  mailtoHref?: string;
}> {
  const { channel, customer, portalUrl, businessName } = input;

  if (channel === "copy") {
    const ok = await copyTextToClipboard(portalUrl);
    return {
      ok,
      deferred: false,
      message: ok ? "Portal link copied" : "Could not copy — select the link and copy manually",
    };
  }

  if (channel === "mailto") {
    if (!customer.email.trim()) {
      return {
        ok: false,
        deferred: false,
        message: "Add an email on the customer before drafting an invite",
      };
    }
    const mailtoHref = buildPortalInviteMailto({
      toEmail: customer.email,
      portalUrl,
      customerName: displayName(customer),
      businessName,
    });
    return {
      ok: true,
      deferred: false,
      message: "Opening mail draft",
      mailtoHref,
    };
  }

  // Clean hook for next connectors — do not pretend they sent.
  if (channel === "email") {
    return {
      ok: false,
      deferred: true,
      message: "Live Resend portal invite is next — use Copy link or Email draft for now",
    };
  }

  return {
    ok: false,
    deferred: true,
    message: "Live Twilio portal invite is next — use Copy link for now",
  };
}

export async function linkCustomerPortalAuthUser(
  customerId: string,
  authUserId: string | null,
): Promise<{ customer: Customer | null; error: string | null }> {
  const workspace = getWorkspaceState();

  if (
    workspace.orgId &&
    isSupabaseConfigured() &&
    workspace.userId
  ) {
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("link_customer_portal_user", {
        p_customer_id: customerId,
        p_auth_user_id: authUserId,
      });
      if (error) {
        // Fall through to local write so office UX still works offline / on older RPC.
      } else if (data && typeof data === "object") {
        const linked = linkPortalCustomerLocally(customerId, authUserId);
        return { customer: linked, error: null };
      }
    } catch {
      // Local fallback below.
    }
  }

  const linked = linkPortalCustomerLocally(customerId, authUserId);
  if (!linked) {
    return { customer: null, error: "Customer not found" };
  }
  return { customer: linked, error: null };
}

/** Clear portal auth link without deleting the customer. */
export async function unlinkCustomerPortalAuthUser(
  customerId: string,
): Promise<{ customer: Customer | null; error: string | null }> {
  return linkCustomerPortalAuthUser(customerId, null);
}

/** Mark invite pending in notes when office copies/drafts — light local signal. */
export function markPortalInviteDrafted(customer: Customer): Customer {
  const stamp = new Date().toISOString();
  const already = customer.notes.some((note) =>
    note.body.startsWith("Portal invite drafted"),
  );
  if (already) {
    const next = { ...customer, updatedAt: stamp };
    upsertCustomer(next);
    return next;
  }
  const next: Customer = {
    ...customer,
    updatedAt: stamp,
    notes: [
      {
        id: `note-portal-invite-${Date.now().toString(36)}`,
        body: "Portal invite drafted (link/mailto) — waiting for customer to sign in",
        createdAt: stamp,
        scope: "customer",
        siteId: null,
      },
      ...customer.notes,
    ],
  };
  upsertCustomer(next);
  return next;
}
