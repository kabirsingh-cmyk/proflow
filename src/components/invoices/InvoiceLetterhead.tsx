import { initialsFromName, type WorkspaceSettings } from "@/lib/settings";

type LetterheadSettings = Pick<
  WorkspaceSettings,
  | "businessName"
  | "businessAddress"
  | "businessPhone"
  | "businessEmail"
  | "website"
  | "logoDataUrl"
>;

export function InvoiceLetterhead({
  settings,
  compact = false,
}: {
  settings: LetterheadSettings;
  compact?: boolean;
}) {
  const name = settings.businessName.trim() || "Your business";
  const initials = initialsFromName(name);
  const contactBits = [
    settings.businessPhone.trim(),
    settings.businessEmail.trim(),
    settings.website.trim(),
  ].filter(Boolean);

  return (
    <header
      className={`invoice-letterhead${compact ? " is-compact" : ""}`}
      data-has-logo={settings.logoDataUrl ? "true" : "false"}
    >
      <div className="invoice-brand-mark">
        {settings.logoDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- tenant-uploaded data URL from settings
          <img
            src={settings.logoDataUrl}
            alt={`${name} logo`}
            className="invoice-logo-img"
          />
        ) : (
          <div className="invoice-logo-fallback" aria-hidden="true">
            {initials}
          </div>
        )}
      </div>
      <div className="invoice-brand-copy">
        <p className="invoice-brand-name">{name}</p>
        {!compact && settings.businessAddress.trim() ? (
          <p className="invoice-brand-line">{settings.businessAddress.trim()}</p>
        ) : null}
        {!compact && contactBits.length > 0 ? (
          <p className="invoice-brand-line">{contactBits.join(" · ")}</p>
        ) : null}
      </div>
    </header>
  );
}
