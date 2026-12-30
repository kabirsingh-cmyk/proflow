"use client";

import { useCallback, useState, useSyncExternalStore, useTransition } from "react";
import { useMembershipRole } from "@/components/auth/RoleGate";
import {
  Field,
  FilePicker,
  SectionCard,
  TextInput,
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
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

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
  const role = useMembershipRole();
  const isOwner = role === "owner";
  const signInEmail = useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().userEmail,
    () => getServerWorkspaceState().userEmail,
  );
  const [draftState, setDraftState] = useState<Partial<OwnerFields>>({});
  const draft = { ...ownerFromSettings(settings), ...draftState };
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  function patchDraft(patch: Partial<OwnerFields>) {
    setDraftState((d) => ({ ...d, ...patch }));
  }

  function saveProfile() {
    startTransition(() => {
      const patch: Partial<OwnerFields> = {};
      if (draftState.ownerName !== undefined) {
        patch.ownerName = draftState.ownerName.trim();
      }
      if (draftState.ownerEmail !== undefined) {
        patch.ownerEmail = draftState.ownerEmail.trim();
      }
      if (draftState.ownerPhone !== undefined) {
        patch.ownerPhone = draftState.ownerPhone.trim();
      }
      if (draftState.ownerPhotoDataUrl !== undefined) {
        patch.ownerPhotoDataUrl = draftState.ownerPhotoDataUrl;
      }
      saveSettings(patch);
      setDraftState({});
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

      {isOwner ? (
        <SectionCard
          id="profile-information"
          title="Profile Information"
          description="Your photo, name, and contact email — personal to you, not the business."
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
            <Field label="Contact email" hint="Teammates see your name on the roster.">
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
      ) : (
        <SectionCard
          id="profile-information"
          title="Profile Information"
          description="Your email for this shop."
        >
          <div className="fields fields-tight">
            <Field label="Email">
              <TextInput
                type="email"
                value={signInEmail ?? ""}
                disabled
                onChange={() => undefined}
              />
            </Field>
          </div>
        </SectionCard>
      )}

      <SectionCard
        id="notification-preferences"
        title="Notification Preferences"
        description="Manage how you receive notifications from Jobsflow."
      >
        <PushNotificationsRow
          checked={settings.pushNotifications}
          flash={flash}
        />
      </SectionCard>

      <UpdatePasswordCard flash={flash} />
      <TwoFactorCard flash={flash} />
      <BrowserSessionsCard flash={flash} />
      <DeleteAccountCard flash={flash} />
    </div>
  );
}
