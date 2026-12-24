"use client";

import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createFirstCustomerAndJob,
  dayBoardPath,
  markOnboardingComplete,
  ONBOARDING_STEPS,
  saveCompanyStep,
  seedOnboardingDemoJob,
  type OnboardingStepId,
} from "@/lib/onboarding";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
} from "@/lib/settings";
import { inviteMember, type BuiltInRoleId } from "@/lib/team";
import {
  getWorkspaceState,
  resetWorkspace,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { clearAppLocalStorage } from "@/lib/auth/clear-app-storage";

type Step = OnboardingStepId;

export function OnboardingWizard() {
  const router = useRouter();
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );

  const [step, setStep] = useState<Step>("company");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [businessName, setBusinessName] = useState(
    settings.businessName || workspace.orgName || "",
  );
  const [ownerName, setOwnerName] = useState(settings.ownerName || "");
  const [businessPhone, setBusinessPhone] = useState(
    settings.businessPhone || "",
  );
  const [businessAddress, setBusinessAddress] = useState(
    settings.businessAddress || "",
  );
  const [laborRate, setLaborRate] = useState(
    settings.laborRateCents != null ? String(settings.laborRateCents / 100) : "",
  );

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"office" | "field">("field");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);

  const [customerLabel, setCustomerLabel] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [jobAddress, setJobAddress] = useState("");

  const stepIndex = useMemo(
    () => Math.max(0, ONBOARDING_STEPS.findIndex((item) => item.id === step)),
    [step],
  );

  function go(next: Step) {
    setError(null);
    setInfo(null);
    setStep(next);
  }

  function finishToBoard() {
    startTransition(() => {
      markOnboardingComplete();
      router.replace(dayBoardPath());
      router.refresh();
    });
  }

  function onCompanySubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(() => {
      try {
        saveCompanyStep({
          businessName,
          businessPhone,
          businessAddress,
          ownerName,
          laborRate,
        });
        go("team");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save company");
      }
    });
  }

  function onInviteSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);
    if (!inviteEmail.trim()) {
      setError("Email is required to send an invite");
      return;
    }
    startTransition(async () => {
      const roleId: BuiltInRoleId =
        inviteRole === "office" ? "manager" : "crew_standard";
      const result = await inviteMember({
        email: inviteEmail,
        fullName: inviteName,
        roleId,
        crewIds: [],
      });
      if (result.error && !result.inviteUrl) {
        setError(result.error);
        return;
      }
      setInviteUrl(result.inviteUrl);
      setInfo(
        result.inviteUrl
          ? "Invite ready — copy the link, then continue."
          : "Invite saved on the roster.",
      );
      if (result.error) setError(result.error);
    });
  }

  function onFirstWorkSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(() => {
      try {
        createFirstCustomerAndJob({
          companyOrName: customerLabel,
          phone: customerPhone,
          email: customerEmail,
          jobTitle,
          addressLine: jobAddress,
        });
        go("done");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not create customer/job",
        );
      }
    });
  }

  function onDemo() {
    setError(null);
    startTransition(() => {
      try {
        seedOnboardingDemoJob();
        go("done");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not load demo job",
        );
      }
    });
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInfo("Invite link copied.");
    } catch {
      setInfo(inviteUrl);
    }
  }

  async function signOut() {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    resetWorkspace();
    clearAppLocalStorage();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="auth-shell onboarding-shell">
      <div className="auth-card onboarding-card">
        <p className="brand auth-brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </p>

        <ol className="onboarding-progress" aria-label="Setup progress">
          {ONBOARDING_STEPS.map((item, index) => {
            const state =
              index < stepIndex
                ? "is-done"
                : index === stepIndex
                  ? "is-current"
                  : "";
            return (
              <li key={item.id} className={state}>
                <span className="onboarding-progress-index">{index + 1}</span>
                <span className="onboarding-progress-label">{item.label}</span>
              </li>
            );
          })}
        </ol>

        {step === "company" ? (
          <>
            <h1 className="auth-title">Your company</h1>
            <p className="auth-copy">
              This shows on the day board, invoices, and invites. You can change
              it later in Business settings.
            </p>
            <form className="auth-form" onSubmit={onCompanySubmit}>
              <label className="field">
                <span>Company name</span>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  autoComplete="organization"
                  required
                  placeholder="Edwards Commercial HVAC"
                />
              </label>
              <label className="field">
                <span>Your name</span>
                <input
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  autoComplete="name"
                  placeholder="Greg Edwards"
                />
              </label>
              <label className="field">
                <span>Business phone</span>
                <input
                  value={businessPhone}
                  onChange={(e) => setBusinessPhone(e.target.value)}
                  autoComplete="tel"
                  placeholder="(510) 555-0198"
                />
              </label>
              <label className="field">
                <span>Address (optional)</span>
                <input
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  autoComplete="street-address"
                  placeholder="Shop or office address"
                />
              </label>
              <label className="field">
                <span>Labor rate ($/hr)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={laborRate}
                  onChange={(e) => setLaborRate(e.target.value)}
                  required
                  placeholder="125"
                />
              </label>
              {error ? <p className="auth-error">{error}</p> : null}
              <button type="submit" className="btn-primary" disabled={isPending}>
                {isPending ? "Saving…" : "Continue"}
              </button>
            </form>
          </>
        ) : null}

        {step === "team" ? (
          <>
            <h1 className="auth-title">Invite your team</h1>
            <p className="auth-copy">
              Optional — send one invite now, or skip and do it from Team later.
              Join-by-code still works for field and office.
            </p>
            <form className="auth-form" onSubmit={onInviteSubmit}>
              <label className="field">
                <span>Teammate email</span>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="alex@yourshop.com"
                />
              </label>
              <label className="field">
                <span>Name (optional)</span>
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  autoComplete="name"
                />
              </label>
              <fieldset className="field">
                <legend className="field-label">Role</legend>
                <div
                  className="auth-channel"
                  role="radiogroup"
                  aria-label="Invite role"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={inviteRole === "field"}
                    className={inviteRole === "field" ? "is-active" : undefined}
                    onClick={() => setInviteRole("field")}
                    disabled={isPending}
                  >
                    Field tech
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={inviteRole === "office"}
                    className={inviteRole === "office" ? "is-active" : undefined}
                    onClick={() => setInviteRole("office")}
                    disabled={isPending}
                  >
                    Office
                  </button>
                </div>
              </fieldset>
              {inviteUrl ? (
                <div className="onboarding-invite-ready">
                  <p className="auth-info auth-info-tight">
                    Share this link so they can join without creating a separate
                    company.
                  </p>
                  <code className="onboarding-invite-url">{inviteUrl}</code>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => void copyInvite()}
                  >
                    Copy link
                  </button>
                </div>
              ) : null}
              {error ? <p className="auth-error">{error}</p> : null}
              {info ? <p className="auth-info">{info}</p> : null}
              <div className="onboarding-actions">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isPending}
                >
                  {isPending ? "Sending…" : inviteUrl ? "Send another" : "Send invite"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isPending}
                  onClick={() => go("firstWork")}
                >
                  {inviteUrl ? "Continue" : "Skip for now"}
                </button>
              </div>
            </form>
          </>
        ) : null}

        {step === "firstWork" ? (
          <>
            <h1 className="auth-title">First customer & job</h1>
            <p className="auth-copy">
              Put one real stop on today&apos;s board — or try a demo job, or skip
              and land on an empty day.
            </p>
            <form className="auth-form" onSubmit={onFirstWorkSubmit}>
              <label className="field">
                <span>Customer or company</span>
                <input
                  value={customerLabel}
                  onChange={(e) => setCustomerLabel(e.target.value)}
                  required
                  placeholder="Harbor View Offices"
                />
              </label>
              <label className="field">
                <span>Job title</span>
                <input
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Rooftop RTU checkup"
                />
              </label>
              <div className="field-grid-2">
                <label className="field">
                  <span>Phone</span>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    autoComplete="tel"
                  />
                </label>
                <label className="field">
                  <span>Email</span>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    autoComplete="email"
                  />
                </label>
              </div>
              <label className="field">
                <span>Site address (optional)</span>
                <input
                  value={jobAddress}
                  onChange={(e) => setJobAddress(e.target.value)}
                  placeholder="88 Embarcadero, San Francisco"
                />
              </label>
              {error ? <p className="auth-error">{error}</p> : null}
              <div className="onboarding-actions">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isPending}
                >
                  {isPending ? "Creating…" : "Add to day board"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isPending}
                  onClick={onDemo}
                >
                  Try a demo job
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={isPending}
                  onClick={() => go("done")}
                >
                  Skip for now
                </button>
              </div>
            </form>
          </>
        ) : null}

        {step === "done" ? (
          <>
            <h1 className="auth-title">You&apos;re on the board</h1>
            <p className="auth-copy">
              {settings.businessName || "Your shop"} is ready. Open today&apos;s
              day board to dispatch, schedule, and run the loop — no trades or
              payments wizard in the way.
            </p>
            {workspace.orgSlug ? (
              <p className="auth-info">
                Workspace code for teammates:{" "}
                <strong>{workspace.orgSlug}</strong>
              </p>
            ) : null}
            <div className="onboarding-actions onboarding-actions-stack">
              <button
                type="button"
                className="btn-primary"
                disabled={isPending}
                onClick={finishToBoard}
              >
                {isPending ? "Opening…" : "Open day board"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isPending}
                onClick={() => {
                  markOnboardingComplete();
                  router.push("/price-book");
                }}
              >
                Build my price book
              </button>
              <p className="field-hint">
                Optional: AI drafts a starter catalog — you confirm every price.
              </p>
            </div>
          </>
        ) : null}

        <p className="auth-switch">
          Wrong account?{" "}
          <button
            type="button"
            className="auth-text-btn"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </p>
      </div>
    </div>
  );
}
