"use client";

import { useCallback, useState, useTransition } from "react";
import {
  Field,
  FilePicker,
  SectionCard,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import {
  BrowserSessionsCard,
  DeleteAccountCard,
  PushNotificationsRow,
  TwoFactorCard,
  UpdatePasswordCard,
} from "@/components/settings/ProfileSecurityPanels";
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
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }, []);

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
          description="Preference for transactional and marketing texts. Live SMS delivery stays parked with Twilio; email notify uses Resend when configured."
          checked={settings.smsNotifications}
          onChange={(smsNotifications) => {
            saveSettings({ smsNotifications });
            flash("Notification preferences updated");
          }}
        />
        <PushNotificationsRow
          checked={settings.pushNotifications}
          flash={flash}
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

      <UpdatePasswordCard flash={flash} />
      <TwoFactorCard flash={flash} />
      <BrowserSessionsCard flash={flash} />
      <DeleteAccountCard flash={flash} />
    </div>
  );
}
