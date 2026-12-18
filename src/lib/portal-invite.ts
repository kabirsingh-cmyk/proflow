/** Office portal invite / link helpers — copy + mailto + live Resend email. */

import {
  displayName,
  upsertCustomer,
  type Customer,
} from "@/lib/customers";
import { emitNotify } from "@/lib/notify/bus";
import { renderPortalInviteEmail } from "@/lib/notify/email-fields";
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

export function buildPortalInviteContent(input: {
  toEmail: string;
  portalUrl: string;
  customerName?: string;
  businessName?: string | null;
}): { subject: string; body: string } {
  return renderPortalInviteEmail(
    {
      portalUrl: input.portalUrl,
      customerName: input.customerName,
      businessName: input.businessName || undefined,
    },
    input.toEmail,
  );
}

/** Prefill a local mail draft — opens the office user's mail app. */
export function buildPortalInviteMailto(input: {
  toEmail: string;
  portalUrl: string;
  customerName?: string;
  businessName?: string | null;
}): string {
  const { subject, body } = buildPortalInviteContent(input);
  return `mailto:${encodeURIComponent(input.toEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Delivery: copy + mailto always; live Resend email via notify bus;
 * SMS stays deferred (Twilio).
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

  if (channel === "email") {
    if (!customer.email.trim()) {
      return {
        ok: false,
        deferred: false,
        message: "Add an email on the customer before sending an invite",
      };
    }
    const fields = {
      portalUrl,
      customerName: displayName(customer),
      businessName: businessName || undefined,
    };
    const content = buildPortalInviteContent({
      toEmail: customer.email,
      ...fields,
    });
    const result = await emitNotify({
      kind: "portal_invite",
      channel: "email",
      to: customer.email,
      subject: content.subject,
      body: content.body,
      fields,
      entityId: customer.id,
      customerId: customer.id,
      dedupeKey: `portal_invite:${customer.id}:${Date.now().toString(36)}`,
      force: true,
      meta: {
        portalUrl,
        businessName: businessName || undefined,
        shopDisplayName: businessName || undefined,
      },
    });
    if (result.ok) {
      const via =
        result.provider === "resend" ? "Resend" : "demo mock (no Resend key)";
      return {
        ok: true,
        deferred: false,
        message: `Portal invite emailed via ${via}`,
      };
    }
    return {
      ok: false,
      deferred: Boolean(result.skipped && result.reason === "provider_not_configured"),
      message:
        result.reason === "missing_from_email"
          ? "Resend key is set but RESEND_FROM_EMAIL is missing"
          : result.reason === "proflow_messages_off"
            ? "Turn on customer messages in Business settings to send"
            : result.reason === "messaging_not_approved" ||
                result.reason ===
                  "Customer messages are turned off until your account is approved — contact support."
              ? "Customer messages are turned off until your account is approved — contact support."
              : result.reason || "Could not send portal invite email",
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
        body: "Portal invite drafted / emailed — waiting for customer to sign in",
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
