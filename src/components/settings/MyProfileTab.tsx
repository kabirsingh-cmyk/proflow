"use client";

import { useState, useTransition } from "react";
import {
  Field,
  FilePicker,
  SectionCard,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import {
  initialsFromName,
  readImageAsDataUrl,
  saveSettings,
  type WorkspaceSettings,
} from "@/lib/settings";

type OwnerFields = {
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  ownerPhotoDataUrl: string | null;
};

function ownerFromSettings(settings: WorkspaceSettings): OwnerFields {
  return {
    ownerName: settings.ownerName,
    ownerEmail: settings.ownerEmail,
    ownerPhone: settings.ownerPhone,
    ownerPhotoDataUrl: settings.ownerPhotoDataUrl,
  };
}

export function MyProfileTab({ settings }: { settings: WorkspaceSettings }) {
  const [draftState, setDraftState] = useState<OwnerFields | null>(null);
  const draft = draftState ?? ownerFromSettings(settings);
  const [passwordDraft, setPasswordDraft] = useState({
    current: "",
    next: "",
    confirm: "",
  });
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [twoFactorOn, setTwoFactorOn] = useState(false);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function patchDraft(patch: Partial<OwnerFields>) {
    setDraftState((d) => ({ ...(d ?? ownerFromSettings(settings)), ...patch }));
  }

  function saveProfile() {
    startTransition(() => {
      saveSettings({
        ownerName: draft.ownerName.trim(),
        ownerEmail: draft.ownerEmail.trim(),
        ownerPhone: draft.ownerPhone.trim(),
        ownerPhotoDataUrl: draft.ownerPhotoDataUrl,
      });
      setDraftState(null);
      flash("Saved.");
    });
  }

  async function onPickPhoto(file: File) {
    try {
      const dataUrl = await readImageAsDataUrl(file);
      patchDraft({ ownerPhotoDataUrl: dataUrl });
    } catch {
      flash("We could not read that file as a photo");
    }
  }

  return (
    <div className="tab-stack">
      {toast ? <Toast>{toast}</Toast> : null}

      <SectionCard
        id="profile-information"
        title="Profile Information"
        description="Your photo, name, and email — personal to you, not the business."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={saveProfile}
            disabled={isPending}
          >
            {isPending ? "Saving…" : "Save"}
          </button>
        }
      >
        <FilePicker
          label="Choose photo"
          accept="image/png,image/jpeg,image/webp,image/avif,image/heic,.heic"
          previewUrl={draft.ownerPhotoDataUrl}
          initials={initialsFromName(draft.ownerName)}
          onPick={onPickPhoto}
          onRemove={() => patchDraft({ ownerPhotoDataUrl: null })}
        />
        <div className="fields fields-tight">
          <Field label="Name">
            <TextInput
              value={draft.ownerName}
              required
              onChange={(ownerName) => patchDraft({ ownerName })}
            />
          </Field>
          <Field label="Email" hint="Used to sign in. Teammates see your name on the roster.">
            <TextInput
              type="email"
              value={draft.ownerEmail}
              required
              onChange={(ownerEmail) => patchDraft({ ownerEmail })}
            />
          </Field>
          <Field label="Phone">
            <TextInput
              type="tel"
              value={draft.ownerPhone}
              onChange={(ownerPhone) => patchDraft({ ownerPhone })}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        id="notification-preferences"
        title="Notification Preferences"
        description="Manage how you receive notifications from Jobsflow."
      >
        <ToggleRow
          label="SMS notifications"
          description="Receive transactional and marketing text messages, including account updates, service notifications, and promotional offers."
          checked={settings.smsNotifications}
          onChange={(smsNotifications) => {
            saveSettings({ smsNotifications });
            flash("Notification preferences updated");
          }}
        />
        <ToggleRow
          label="Push notifications"
          description="Get updates as push notifications on this device. (Requires installed app — stubbed for web MVP.)"
          checked={settings.pushNotifications}
          onChange={(pushNotifications) => {
            saveSettings({ pushNotifications });
            flash("Notification preferences updated");
          }}
        />
      </SectionCard>

      <SectionCard
        id="maps"
        title="Maps"
        description="Which app should open when you tap an address or directions link."
      >
        <div className="choice-row">
          {(
            [
              ["google", "Google Maps"],
              ["apple", "Apple Maps"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`choice-pill${settings.mapsApp === value ? " is-selected" : ""}`}
              onClick={() => {
                saveSettings({ mapsApp: value });
                flash(`${label} selected`);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        id="password"
        title="Update Password"
        description="Enter your current password, then your new one twice."
      >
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
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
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
            setPasswordDraft({ current: "", next: "", confirm: "" });
            flash("Password updated (local MVP stub)");
          }}
        >
          Update password
        </button>
      </SectionCard>

      <SectionCard
        id="two-factor"
        title="Two Factor Authentication"
        description="Add a second step at login using an authenticator app."
      >
        <ToggleRow
          label="Authenticator app"
          description={
            twoFactorOn
              ? "Enabled. Recovery codes are shown once at setup (stub)."
              : "Tap Enable, confirm password, scan QR, enter the 6-digit code."
          }
          checked={twoFactorOn}
          onChange={(next) => {
            setTwoFactorOn(next);
            flash(next ? "2FA enabled (stub)" : "2FA disabled (stub)");
          }}
        />
        {twoFactorOn ? (
          <div className="inline-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => flash("Recovery codes: PF-DEMO-01 … PF-DEMO-08")}
            >
              Show recovery codes
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => flash("Recovery codes regenerated (stub)")}
            >
              Regenerate recovery codes
            </button>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="browser-sessions"
        title="Browser Sessions"
        description="Where you're currently signed in."
      >
        <div className="session-list">
          <div className="session-row">
            <div>
              <p className="link-title">This browser · San Francisco</p>
              <p className="link-sub">Active now · Chrome on Linux</p>
            </div>
            <span className="badge">Current</span>
          </div>
          <div className="session-row">
            <div>
              <p className="link-title">iPhone · Mission District</p>
              <p className="link-sub">2 days ago · Safari</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => flash("Other browser sessions signed out (stub)")}
        >
          Log out other browser sessions
        </button>
      </SectionCard>

      <SectionCard
        id="delete-account"
        title="Delete Account"
        description="Permanently deletes your user account and its data. This can't be undone."
      >
        <button
          type="button"
          className="btn btn-danger"
          onClick={() =>
            flash("Delete account requires confirmation in a later auth build")
          }
        >
          Delete account
        </button>
      </SectionCard>
    </div>
  );
}
