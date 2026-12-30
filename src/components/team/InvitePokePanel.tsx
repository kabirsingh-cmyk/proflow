"use client";

import { useEffect, useState, useTransition } from "react";
import { useNotifyProviderStatus } from "@/lib/notify/status-client";
import {
  buildInviteMailto,
  copyTextToClipboard,
  formatShortDate,
  peekInviteLink,
  refreshInvite,
  sendTeamInviteEmail,
  type TeamMember,
} from "@/lib/team";
import { getWorkspaceState } from "@/lib/workspace/store";

type InvitePokePanelProps = {
  member: TeamMember;
  /** Compact inline variant for roster cards. */
  compact?: boolean;
  /** Prefill link when just created from InviteMemberForm. */
  initialInviteUrl?: string | null;
  initialMembershipRole?: string | null;
  initialExpiresAt?: string | null;
  /** Show the link and Copy only. Refresh and Revoke stay hidden. */
  shareOnly?: boolean;
  onToast?: (message: string) => void;
  onRevoke?: () => void;
};

export function InvitePokePanel({
  member,
  compact = false,
  initialInviteUrl = null,
  initialMembershipRole = null,
  initialExpiresAt = null,
  shareOnly = false,
  onToast,
  onRevoke,
}: InvitePokePanelProps) {
  const [inviteUrl, setInviteUrl] = useState<string | null>(initialInviteUrl);
  const [membershipRole, setMembershipRole] = useState<string | null>(
    initialMembershipRole,
  );
  const [expiresAt, setExpiresAt] = useState<string | null>(initialExpiresAt);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();
  const { resendReady, status: notifyStatus, loading: notifyLoading } =
    useNotifyProviderStatus();

  function applyInviteMessage(message: string | null, hasUrl: boolean) {
    if (!message) {
      setError(null);
      setHint(null);
      return;
    }
    // Offline/demo copy is expected — keep it as a hint, not a hard error.
    if (hasUrl && /deferred|resend|pending|mail draft/i.test(message)) {
      setHint(message);
      setError(null);
      return;
    }
    setError(message);
    setHint(null);
  }

  const initialInviteKey = initialInviteUrl
    ? `${initialInviteUrl}:${initialMembershipRole ?? ""}:${initialExpiresAt ?? ""}`
    : "";
  const [syncedInitialInviteKey, setSyncedInitialInviteKey] = useState(initialInviteKey);
  if (initialInviteUrl && initialInviteKey !== syncedInitialInviteKey) {
    setSyncedInitialInviteKey(initialInviteKey);
    setInviteUrl(initialInviteUrl);
    setMembershipRole(initialMembershipRole);
    setExpiresAt(initialExpiresAt);
  }

  useEffect(() => {
    if (initialInviteUrl) {
      return;
    }
    let cancelled = false;
    startTransition(async () => {
      const result = await peekInviteLink(member.id);
      if (cancelled) return;
      if (result.inviteUrl) {
        setInviteUrl(result.inviteUrl);
        setMembershipRole(result.membershipRole);
        setExpiresAt(result.expiresAt);
      }
      applyInviteMessage(result.error, Boolean(result.inviteUrl));
    });
    return () => {
      cancelled = true;
    };
  }, [
    member.id,
    initialInviteUrl,
    initialMembershipRole,
    initialExpiresAt,
  ]);

  function flash(message: string) {
    onToast?.(message);
  }

  function ensureLink(then: (url: string) => void) {
    startTransition(async () => {
      let url = inviteUrl;
      if (!url) {
        const result = await refreshInvite(member.id);
        if (result.inviteUrl) {
          url = result.inviteUrl;
          setInviteUrl(result.inviteUrl);
          setMembershipRole(result.membershipRole);
          setExpiresAt(result.expiresAt);
        }
        applyInviteMessage(result.error, Boolean(result.inviteUrl));
        if (!url) {
          flash(result.error || "Could not create invite link");
          return;
        }
      }
      then(url);
    });
  }

  function onCopy() {
    ensureLink(async (url) => {
      const ok = await copyTextToClipboard(url);
      if (ok) {
        setCopied(true);
        flash("Invite link copied");
        window.setTimeout(() => setCopied(false), 2000);
      } else {
        flash("Select the link and copy manually");
      }
    });
  }

  function onEmailPoke() {
    ensureLink((url) => {
      const orgName = getWorkspaceState().orgName;
      const href = buildInviteMailto({
        toEmail: member.email,
        inviteUrl: url,
        inviteeName: member.fullName,
        orgName,
      });
      window.location.href = href;
      flash("Opened email draft — send from your mail app");
    });
  }

  function onSendEmail() {
    if (!resendReady) {
      flash(
        notifyStatus.resend.keyPresent
          ? "Resend key is set but RESEND_FROM_EMAIL is missing"
          : "Resend is not configured — use Email poke for now",
      );
      return;
    }
    ensureLink((url) => {
      startTransition(async () => {
        const result = await sendTeamInviteEmail({
          member,
          inviteUrl: url,
          orgName: getWorkspaceState().orgName,
        });
        flash(result.message);
      });
    });
  }

  function onRefresh() {
    startTransition(async () => {
      const result = await refreshInvite(member.id);
      if (result.inviteUrl) {
        setInviteUrl(result.inviteUrl);
        setMembershipRole(result.membershipRole);
        setExpiresAt(result.expiresAt);
        const ok = await copyTextToClipboard(result.inviteUrl);
        flash(ok ? "Link refreshed and copied" : "Link refreshed");
      } else {
        flash(result.error || "Could not refresh invite");
      }
      applyInviteMessage(result.error, Boolean(result.inviteUrl));
    });
  }

  const roleHint = membershipRole ? ` as ${membershipRole}` : "";
  const joinsAs = membershipRole
    ? `Joins as ${membershipRole.slice(0, 1).toUpperCase()}${membershipRole.slice(1)}`
    : "";
  const invitedLabel = member.invitedAt
    ? `Invited ${formatShortDate(member.invitedAt)}`
    : "Pending invite";

  return (
    <div
      className={`invite-poke${compact ? " invite-poke-compact" : ""}`}
      data-member-id={member.id}
    >
      <div className="invite-poke-head">
        <div>
          <p className="invite-poke-kicker">Invite / confirm · admin+</p>
          <h3 className="invite-poke-title">
            {compact
              ? "Share invite"
              : member.status === "active"
                ? "Send confirm link"
                : "Pending invitation"}
          </h3>
          <p className="invite-poke-copy">
            {member.status === "active" && !member.invitedAt
              ? "They are already on the roster — mint a link so they can activate their account"
              : invitedLabel}
            {roleHint}. Copy the link, open a mail draft, or send via Resend when
            configured.
          </p>
        </div>
      </div>

      <label className="field invite-poke-link-field">
        <span className="field-label">Invite link</span>
        <input
          className="field-control"
          readOnly
          value={inviteUrl ?? ""}
          placeholder={
            isPending ? "Loading invite link…" : "Refresh to mint a link"
          }
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>

      {shareOnly && joinsAs ? <p className="field-hint">{joinsAs}</p> : null}

      {expiresAt ? (
        <p className="field-hint invite-poke-expiry">
          Expires {formatShortDate(expiresAt)} · signup uses {member.email}
        </p>
      ) : (
        <p className="field-hint invite-poke-expiry">
          They sign up with {member.email || "the invited email"}
        </p>
      )}

      {hint ? <p className="field-hint">{hint}</p> : null}
      {error ? <p className="form-error">{error}</p> : null}

      <div className="invite-poke-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={isPending}
          onClick={onCopy}
        >
          {copied ? "Copied" : shareOnly ? "Copy" : "Copy link"}
        </button>
        {shareOnly ? null : (
          <>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending || !member.email.trim()}
              onClick={onEmailPoke}
            >
              Email poke
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={
                isPending ||
                notifyLoading ||
                !resendReady ||
                !member.email.trim()
              }
              title={
                resendReady
                  ? "Send invite via Resend"
                  : notifyStatus.resend.keyPresent
                    ? "Set RESEND_FROM_EMAIL to enable Send email"
                    : "Configure Resend to enable Send email"
              }
              onClick={onSendEmail}
            >
              {resendReady ? "Send email" : "Send email (Resend)"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isPending}
              onClick={onRefresh}
            >
              Refresh link
            </button>
            {onRevoke ? (
              <button
                type="button"
                className="btn btn-ghost danger-text"
                disabled={isPending}
                onClick={onRevoke}
              >
                Revoke
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
