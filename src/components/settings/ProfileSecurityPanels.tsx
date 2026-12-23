"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Field,
  SectionCard,
  TextInput,
  ToggleRow,
} from "@/components/settings/ui";
import {
  formatSignedInAt,
  humanizeSecurityError,
  parseBrowserLabel,
  readPushPermission,
  requestPushPermission,
  sendTestPushNotification,
  userHasPasswordIdentity,
  type PushPermissionState,
} from "@/lib/auth/security";
import { createClient } from "@/lib/supabase/client";
import { saveSettings } from "@/lib/settings";
import { clearAppLocalStorage } from "@/lib/auth/clear-app-storage";

type FactorInfo = {
  id: string;
  friendly_name?: string;
  factor_type: string;
  status: string;
  created_at: string;
};

type EnrollDraft = {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
};

export function PushNotificationsRow({
  checked,
  flash,
}: {
  checked: boolean;
  flash: (message: string) => void;
}) {
  const [permission, setPermission] = useState<PushPermissionState>(() =>
    typeof window === "undefined" ? "default" : readPushPermission(),
  );

  async function onToggle(next: boolean) {
    if (!next) {
      saveSettings({ pushNotifications: false });
      flash("Push notifications off for this account preference");
      return;
    }
    const perm = await requestPushPermission();
    setPermission(perm);
    if (perm === "unsupported") {
      saveSettings({ pushNotifications: false });
      flash("This browser does not support notifications");
      return;
    }
    if (perm !== "granted") {
      saveSettings({ pushNotifications: false });
      flash(
        perm === "denied"
          ? "Notifications are blocked in browser settings"
          : "Permission not granted — push stays off",
      );
      return;
    }
    saveSettings({ pushNotifications: true });
    flash("Push allowed on this browser");
  }

  function onTest() {
    if (sendTestPushNotification()) {
      flash("Sent a local test notification");
    } else {
      flash("Allow notifications first, then try again");
    }
  }

  const permLabel =
    permission === "unsupported"
      ? "Unsupported in this browser"
      : permission === "granted"
        ? "Browser permission: allowed"
        : permission === "denied"
          ? "Browser permission: blocked"
          : "Browser permission: not asked yet";

  return (
    <div className="security-push-block">
      <ToggleRow
        label="Push notifications"
        description={`Local browser alerts when this device allows them. ${permLabel}. Remote multi-device push (VAPID / service worker) is a later ship.`}
        checked={checked && permission === "granted"}
        onChange={(next) => {
          void onToggle(next);
        }}
      />
      {permission === "granted" ? (
        <div className="inline-actions security-inline">
          <button type="button" className="btn btn-ghost" onClick={onTest}>
            Send test notification
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function UpdatePasswordCard({
  flash,
}: {
  flash: (message: string) => void;
}) {
  const [passwordDraft, setPasswordDraft] = useState({
    current: "",
    next: "",
    confirm: "",
  });
  const [nonce, setNonce] = useState("");
  const [needsNonce, setNeedsNonce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data, error } = await supabase.auth.getUser();
        if (error) throw error;
        if (cancelled) return;
        setEmail(data.user?.email ?? null);
        setHasPassword(data.user ? userHasPasswordIdentity(data.user) : false);
      } catch {
        if (!cancelled) setHasPassword(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function submitPassword(opts?: { nonce?: string }) {
    if (!passwordDraft.current || !passwordDraft.next) {
      flash("Enter current and new passwords");
      return;
    }
    if (passwordDraft.next !== passwordDraft.confirm) {
      flash("New passwords do not match");
      return;
    }
    if (passwordDraft.next.length < 8) {
      flash("Use a stronger password (8+ characters)");
      return;
    }
    if (!email) {
      flash("No email on this account — set one before changing password");
      return;
    }
    setBusy(true);
    try {
      // Never signInWithPassword on the browser session — that drops AAL2 → /mfa.
      // Server verifies current password on an ephemeral client, then updateUser
      // on the existing cookie session (Kabir #62).
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: passwordDraft.current,
          newPassword: passwordDraft.next,
          ...(opts?.nonce ? { nonce: opts.nonce } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsNonce?: boolean;
        ok?: boolean;
      };
      if (res.ok) {
        setPasswordDraft({ current: "", next: "", confirm: "" });
        setNonce("");
        setNeedsNonce(false);
        flash("Password updated");
        return;
      }
      if (body.needsNonce) {
        const reauth = await fetch("/api/account/reauthenticate", {
          method: "POST",
        });
        const reauthBody = (await reauth.json().catch(() => ({}))) as {
          error?: string;
        };
        if (!reauth.ok) {
          throw new Error(
            reauthBody.error || "Could not send verification code",
          );
        }
        setNeedsNonce(true);
        flash("Check your email for a verification code, then confirm");
        return;
      }
      throw new Error(body.error || `Could not update password (${res.status})`);
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not update password",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="password"
      title="Update Password"
      description={
        hasPassword === false
          ? "This account signs in with Google, Microsoft, or phone — there is no password to change. Use Forgot password on login if you want to add one."
          : "Enter your current password, then your new one twice. Updates the existing session (2FA stays intact — no bounce to MFA)."
      }
    >
      {hasPassword !== false ? (
        <>
          <div className="fields fields-tight">
            <Field label="Current password">
              <TextInput
                type="password"
                value={passwordDraft.current}
                onChange={(current) =>
                  setPasswordDraft((d) => ({ ...d, current }))
                }
              />
            </Field>
            <Field label="New password">
              <TextInput
                type="password"
                value={passwordDraft.next}
                onChange={(next) => setPasswordDraft((d) => ({ ...d, next }))}
              />
            </Field>
            <Field label="Confirm new password">
              <TextInput
                type="password"
                value={passwordDraft.confirm}
                onChange={(confirm) =>
                  setPasswordDraft((d) => ({ ...d, confirm }))
                }
              />
            </Field>
            {needsNonce ? (
              <Field label="Email verification code" hint="From the reauthenticate email Supabase just sent.">
                <TextInput value={nonce} onChange={setNonce} />
              </Field>
            ) : null}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || hasPassword === null || (needsNonce && !nonce.trim())}
            onClick={() =>
              void submitPassword(
                needsNonce ? { nonce: nonce.trim() } : undefined,
              )
            }
          >
            {busy
              ? "Updating…"
              : needsNonce
                ? "Confirm with code"
                : "Update password"}
          </button>
        </>
      ) : (
        <p className="link-sub">
          OAuth / phone accounts stay passwordless until you add email+password
          via a reset link.
        </p>
      )}
    </SectionCard>
  );
}

export function TwoFactorCard({ flash }: { flash: (message: string) => void }) {
  const [factors, setFactors] = useState<FactorInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [enroll, setEnroll] = useState<EnrollDraft | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [friendlyName, setFriendlyName] = useState("Authenticator");
  const [showSecret, setShowSecret] = useState(false);
  const [aal, setAal] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const [{ data: factorData, error: factorError }, { data: aalData }] =
      await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
    if (factorError) throw factorError;
    const verified = (factorData?.totp ?? []).map((f) => ({
      id: f.id,
      friendly_name: f.friendly_name,
      factor_type: f.factor_type,
      status: f.status,
      created_at: f.created_at,
    }));
    // Include unverified leftovers so the user can clean them up.
    const unverified = (factorData?.all ?? [])
      .filter((f) => f.factor_type === "totp" && f.status === "unverified")
      .map((f) => ({
        id: f.id,
        friendly_name: f.friendly_name,
        factor_type: f.factor_type,
        status: f.status,
        created_at: f.created_at,
      }));
    setFactors([...verified, ...unverified]);
    setAal(aalData?.currentLevel ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
      } catch (err) {
        if (!cancelled) {
          flash(
            humanizeSecurityError(
              err instanceof Error ? err.message : "Could not load 2FA status",
            ),
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [flash, refresh]);

  const verifiedCount = factors.filter((f) => f.status === "verified").length;
  const enabled = verifiedCount > 0;

  async function startEnroll() {
    setBusy(true);
    try {
      const supabase = createClient();
      // Drop stale unverified factors so enroll doesn't hit the max.
      for (const f of factors.filter((x) => x.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: friendlyName.trim() || "Authenticator",
      });
      if (error) throw error;
      if (!data?.totp) throw new Error("Enrollment did not return a QR code");
      setEnroll({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      });
      setVerifyCode("");
      setShowSecret(false);
      flash("Scan the QR code, then enter a 6-digit code");
      await refresh();
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not start 2FA enrollment",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnroll() {
    if (!enroll) return;
    const code = verifyCode.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code)) {
      flash("Enter the 6-digit code from your authenticator app");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: challenge, error: challengeError } =
        await supabase.auth.mfa.challenge({ factorId: enroll.factorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: enroll.factorId,
        challengeId: challenge.id,
        code,
      });
      if (verifyError) throw verifyError;
      setEnroll(null);
      setVerifyCode("");
      await refresh();
      flash("Two-factor authentication enabled");
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not verify authenticator",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancelEnroll() {
    if (!enroll) return;
    setBusy(true);
    try {
      const supabase = createClient();
      await supabase.auth.mfa.unenroll({ factorId: enroll.factorId });
      setEnroll(null);
      setVerifyCode("");
      await refresh();
      flash("Enrollment canceled");
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not cancel enrollment",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function unenrollFactor(factorId: string) {
    const ok = window.confirm(
      "Remove this authenticator? You’ll need another verified factor (or none) to sign in.",
    );
    if (!ok) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      await supabase.auth.refreshSession();
      await refresh();
      flash("Authenticator removed");
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not remove authenticator",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="two-factor"
      title="Two Factor Authentication"
      description="Authenticator app (TOTP) via Supabase Auth. SMS 2FA stays parked with Twilio. Recovery codes are not available on hosted Supabase yet — enroll a second authenticator as backup."
    >
      {loading ? (
        <p className="link-sub">Loading authenticator status…</p>
      ) : (
        <>
          <ToggleRow
            label="Authenticator app"
            description={
              enabled
                ? `Enabled · ${verifiedCount} verified factor${
                    verifiedCount === 1 ? "" : "s"
                  }${aal ? ` · session ${aal.toUpperCase()}` : ""}`
                : "Tap Enable, scan the QR with an authenticator app, then enter the 6-digit code."
            }
            checked={enabled || Boolean(enroll)}
            disabled={busy || Boolean(enroll)}
            onChange={(next) => {
              if (next && !enabled) {
                void startEnroll();
              } else if (!next && enabled) {
                const first = factors.find((f) => f.status === "verified");
                if (first) void unenrollFactor(first.id);
              }
            }}
          />

          {factors.length > 0 ? (
            <div className="session-list security-factor-list">
              {factors.map((f) => (
                <div key={f.id} className="session-row">
                  <div>
                    <p className="link-title">
                      {f.friendly_name?.trim() || "Authenticator app"}
                    </p>
                    <p className="link-sub">
                      {f.status === "verified" ? "Verified" : "Unverified"} ·{" "}
                      {formatSignedInAt(f.created_at)} PT
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => void unenrollFactor(f.id)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {enroll ? (
            <div className="security-enroll">
              <p className="link-title">Scan this QR code</p>
              <p className="link-sub">
                Use Google Authenticator, 1Password, Authy, or any TOTP app.
              </p>
              <div className="qr-box security-qr">
                {/* Supabase returns an SVG data URL */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={enroll.qrCode} alt="Authenticator QR code" width={180} height={180} />
              </div>
              <div className="inline-actions security-inline">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowSecret((s) => !s)}
                >
                  {showSecret ? "Hide secret" : "Can’t scan? Show secret"}
                </button>
              </div>
              {showSecret ? (
                <p className="security-secret" tabIndex={0}>
                  {enroll.secret}
                </p>
              ) : null}
              <div className="fields fields-tight">
                <Field label="Friendly name">
                  <TextInput
                    value={friendlyName}
                    onChange={setFriendlyName}
                    disabled={busy}
                  />
                </Field>
                <Field label="6-digit code">
                  <TextInput
                    value={verifyCode}
                    onChange={(v) =>
                      setVerifyCode(v.replace(/\D/g, "").slice(0, 6))
                    }
                  />
                </Field>
              </div>
              <div className="inline-actions security-inline">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => void confirmEnroll()}
                >
                  {busy ? "Verifying…" : "Confirm and enable"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => void cancelEnroll()}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="inline-actions security-inline">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void startEnroll()}
              >
                {enabled ? "Add another authenticator" : "Enable authenticator"}
              </button>
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}

export function BrowserSessionsCard({
  flash,
}: {
  flash: (message: string) => void;
}) {
  const [browserLabel] = useState(() =>
    typeof window === "undefined"
      ? "This browser"
      : parseBrowserLabel(navigator.userAgent),
  );
  const [signedInAt, setSignedInAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase.auth.getSession();
        if (!cancelled) {
          setSignedInAt(data.session?.user?.last_sign_in_at ?? null);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function logoutOthers() {
    const ok = window.confirm(
      "Sign out every other browser and device? This one stays signed in.",
    );
    if (!ok) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut({ scope: "others" });
      if (error) throw error;
      flash("Other browser sessions signed out");
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not sign out other sessions",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="browser-sessions"
      title="Browser Sessions"
      description="Supabase Auth does not expose a full device list to apps. This shows the current session; you can revoke every other signed-in session in one step."
    >
      <div className="session-list">
        <div className="session-row">
          <div>
            <p className="link-title">This browser · {browserLabel}</p>
            <p className="link-sub">
              Active now
              {signedInAt
                ? ` · last sign-in ${formatSignedInAt(signedInAt)} PT`
                : ""}
            </p>
          </div>
          <span className="badge">Current</span>
        </div>
      </div>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy}
        onClick={() => void logoutOthers()}
      >
        {busy ? "Signing out…" : "Log out other browser sessions"}
      </button>
    </SectionCard>
  );
}

export function DeleteAccountCard({
  flash,
}: {
  flash: (message: string) => void;
}) {
  const router = useRouter();
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [hasMfa, setHasMfa] = useState<boolean | null>(null);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const [{ data: userData }, { data: factors }] = await Promise.all([
          supabase.auth.getUser(),
          supabase.auth.mfa.listFactors(),
        ]);
        if (cancelled) return;
        setHasPassword(
          userData.user ? userHasPasswordIdentity(userData.user) : false,
        );
        setHasMfa((factors?.totp?.length ?? 0) > 0);
      } catch {
        if (!cancelled) {
          setHasMfa(false);
          setHasPassword(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function onDelete() {
    if (confirmText.trim() !== "DELETE") {
      flash("Type DELETE in capitals to confirm");
      return;
    }
    if (hasMfa && !/^\d{6}$/.test(mfaCode.replace(/\s+/g, ""))) {
      flash("Enter a fresh 6-digit authenticator code");
      return;
    }
    if (!hasMfa && hasPassword && !password) {
      flash("Enter your current password");
      return;
    }
    const ok = window.confirm(
      "Permanently delete your user account? Memberships are removed. Sole-owner businesses must transfer ownership first.",
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: "DELETE",
          ...(hasMfa
            ? { mfaCode: mfaCode.replace(/\s+/g, "") }
            : { password }),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        ok?: boolean;
      };
      if (!res.ok) {
        throw new Error(body.error || `Delete failed (${res.status})`);
      }
      try {
        const supabase = createClient();
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        /* account already gone */
      }
      clearAppLocalStorage();
      flash("Account deleted");
      router.replace("/login");
      router.refresh();
    } catch (err) {
      flash(
        humanizeSecurityError(
          err instanceof Error ? err.message : "Could not delete account",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  const identityReady =
    hasMfa === true
      ? /^\d{6}$/.test(mfaCode.replace(/\s+/g, ""))
      : hasMfa === false && hasPassword
        ? Boolean(password)
        : hasMfa === false && hasPassword === false
          ? false
          : false;

  return (
    <SectionCard
      id="delete-account"
      title="Delete Account"
      description="Permanently deletes your Auth user. Re-checks identity first (password or authenticator code). Organization memberships cascade off. If you are the only owner of a business, transfer ownership before deleting."
    >
      {!open ? (
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => setOpen(true)}
        >
          Delete account
        </button>
      ) : (
        <div className="security-delete">
          <Field label="Type DELETE to confirm">
            <TextInput value={confirmText} onChange={setConfirmText} />
          </Field>
          {hasMfa ? (
            <Field
              label="Authenticator code"
              hint="Required because 2FA is enrolled on this account."
            >
              <TextInput
                value={mfaCode}
                onChange={(v) => setMfaCode(v.replace(/\D/g, "").slice(0, 6))}
              />
            </Field>
          ) : hasPassword ? (
            <Field label="Current password">
              <TextInput
                type="password"
                value={password}
                onChange={setPassword}
              />
            </Field>
          ) : hasMfa === false && hasPassword === false ? (
            <p className="link-sub">
              Enroll an authenticator or add a password before deleting this
              account.
            </p>
          ) : (
            <p className="link-sub">Checking identity options…</p>
          )}
          <div className="inline-actions security-inline">
            <button
              type="button"
              className="btn btn-danger"
              disabled={
                busy ||
                confirmText.trim() !== "DELETE" ||
                !identityReady
              }
              onClick={() => void onDelete()}
            >
              {busy ? "Deleting…" : "Permanently delete account"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setConfirmText("");
                setPassword("");
                setMfaCode("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </SectionCard>
  );
}
