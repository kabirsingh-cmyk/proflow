"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  Field,
  FilePicker,
  LinkRow,
  SectionCard,
  SelectInput,
  TextArea,
  TextInput,
  ToggleRow,
  Toast,
} from "@/components/settings/ui";
import { useCan } from "@/components/auth/RoleGate";
import { NotifyPanel } from "@/components/settings/NotifyPanel";
import { downloadCustomerBookCsv } from "@/lib/customer-book-export";
import { getCustomersSnapshot } from "@/lib/customers";
import {
  getInvoicesSnapshot,
  getServerInvoicesSnapshot,
  loadHighestInvoiceNumber,
  nextInvoiceNumberToShow,
  subscribeInvoices,
} from "@/lib/invoices";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  loadCustomerBookJobs,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { CONTACT_FORM_SLUG_TAKEN } from "@/lib/contact-form-slug";
import { INDUSTRIES, LICENSE_SUGGESTIONS, type Industry } from "@/lib/industries";
import {
  OVERDUE_AT_OPTIONS,
  TIMEZONE_OPTIONS,
  createLicenseId,
  DEFAULT_PARTS_MARKUP_TIERS,
  STARTER_QUOTE_FEE_PACK_LINES,
  createPartsMarkupTierId,
  createQuoteFeePackLineId,
  emptyQuoteFeePackLine,
  formatTierBand,
  initialsFromName,
  normalizePartsMarkupTiers,
  normalizeQuoteFeePackLines,
  normalizeWebsite,
  readImageAsDataUrl,
  saveSettings,
  zeroRateQuoteFeePackLines,
  type LicenseEntry,
  type OverdueAt,
  type PartsMarkupTier,
  type PaymentTerms,
  type QuoteFeePackLine,
  type TipMode,
  type WorkspaceSettings,
} from "@/lib/settings";

function useTodayIsoDate(): string {
  return useSyncExternalStore(
    () => () => undefined,
    () => new Date().toISOString().slice(0, 10),
    () => "9999-12-31",
  );
}

type BusinessFields = {
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessEmail: string;
  website: string;
  logoDataUrl: string | null;
};

type InvoiceFields = {
  paymentTerms: PaymentTerms;
  customDueDays: number;
  nextInvoiceNumber: number;
  lateFeeEnabled: boolean;
  lateFeePercent: number;
  lateFeeGraceDays: number;
  showOverdueToCustomers: boolean;
  requireRatingBeforePay: boolean;
  tipMode: TipMode;
};

function businessFromSettings(settings: WorkspaceSettings): BusinessFields {
  return {
    businessName: settings.businessName,
    businessAddress: settings.businessAddress,
    businessPhone: settings.businessPhone,
    businessEmail: settings.businessEmail,
    website: settings.website,
    logoDataUrl: settings.logoDataUrl,
  };
}

function invoiceFromSettings(settings: WorkspaceSettings): InvoiceFields {
  return {
    paymentTerms: settings.paymentTerms,
    customDueDays: settings.customDueDays,
    nextInvoiceNumber: settings.nextInvoiceNumber,
    lateFeeEnabled: settings.lateFeeEnabled,
    lateFeePercent: settings.lateFeePercent,
    lateFeeGraceDays: settings.lateFeeGraceDays,
    showOverdueToCustomers: settings.showOverdueToCustomers,
    requireRatingBeforePay: settings.requireRatingBeforePay,
    tipMode: settings.tipMode,
  };
}

function centsInputValue(cents: number): string {
  return (cents / 100).toFixed(2);
}

function parseDollarsToCents(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function PartsMarkupCard({
  settings,
  flash,
}: {
  settings: WorkspaceSettings;
  flash: (message: string) => void;
}) {
  const [enabled, setEnabled] = useState(settings.partsMarkupEnabled);
  const [tiers, setTiers] = useState<PartsMarkupTier[]>(() =>
    normalizePartsMarkupTiers(settings.partsMarkupTiers),
  );
  const [targetMarginDraft, setTargetMarginDraft] = useState<string | null>(
    null,
  );
  const targetMarginPct =
    targetMarginDraft ??
    (settings.targetMarginBps != null
      ? String(settings.targetMarginBps / 100)
      : "");

  const markupSyncKey = `${settings.partsMarkupEnabled}:${settings.updatedAt}:${JSON.stringify(settings.partsMarkupTiers)}`;
  const [syncedMarkupKey, setSyncedMarkupKey] = useState(markupSyncKey);
  if (markupSyncKey !== syncedMarkupKey) {
    setSyncedMarkupKey(markupSyncKey);
    setEnabled(settings.partsMarkupEnabled);
    setTiers(normalizePartsMarkupTiers(settings.partsMarkupTiers));
  }

  function updateTier(next: PartsMarkupTier[]) {
    setTiers(normalizePartsMarkupTiers(next));
  }

  function save() {
    const normalized = normalizePartsMarkupTiers(tiers);
    for (let i = 0; i < normalized.length; i++) {
      const t = normalized[i]!;
      if (t.maxCostCents != null && t.maxCostCents <= t.minCostCents) {
        flash(`Tier ${i + 1}: max must be greater than min`);
        return;
      }
    }
    const marginText = targetMarginPct.trim();
    let targetMarginBps: number | null = null;
    if (marginText) {
      const pct = Number(marginText);
      if (!Number.isFinite(pct) || pct < 5 || pct > 90) {
        flash("Target margin must be between 5% and 90% (or blank for 40% default)");
        return;
      }
      targetMarginBps = Math.round(pct * 100);
    }
    saveSettings({
      partsMarkupEnabled: enabled,
      partsMarkupTiers: normalized,
      targetMarginBps,
    });
    setTiers(normalized);
    setTargetMarginDraft(null);
    flash(
      enabled
        ? `Parts rate card saved (${normalized.length} tier${normalized.length === 1 ? "" : "s"})`
        : "Parts rate card saved (disabled)",
    );
  }

  return (
    <SectionCard
      id="parts-markup"
      title="Parts markup"
      description="Shop rate card: cost bands → % markup on cost. Inventory item pages use this to suggest sell price when you enter cost. Target margin feeds Exception desk margin-drift proposals (#6)."
      actions={
        <button type="button" className="btn btn-primary" onClick={save}>
          Save
        </button>
      }
    >
      <ToggleRow
        label="Suggest sell from rate card"
        description="When on, changing cost on a part fills sell from the matching tier (you can still override)."
        checked={enabled}
        onChange={setEnabled}
      />
      <Field
        label="Target margin (%)"
        hint="Gross margin on price-book sell vs material cost. Blank uses 40%. Exception desk proposes a bump when margin drifts below this."
      >
        <TextInput
          type="number"
          value={targetMarginPct}
          onChange={setTargetMarginDraft}
          placeholder="40"
        />
      </Field>
      <div className="parts-markup-tiers">
        <div className="parts-markup-head">
          <span>Cost from</span>
          <span>Up to (blank = open)</span>
          <span>Markup %</span>
          <span />
        </div>
        {tiers.map((tier, index) => (
          <div key={tier.id} className="parts-markup-row">
            <input
              className="field-control"
              inputMode="decimal"
              aria-label={`Tier ${index + 1} min cost`}
              value={centsInputValue(tier.minCostCents)}
              onChange={(e) => {
                const cents = parseDollarsToCents(e.target.value);
                if (cents == null) return;
                updateTier(
                  tiers.map((t) =>
                    t.id === tier.id ? { ...t, minCostCents: cents } : t,
                  ),
                );
              }}
            />
            <input
              className="field-control"
              inputMode="decimal"
              aria-label={`Tier ${index + 1} max cost`}
              placeholder="Open"
              value={
                tier.maxCostCents == null
                  ? ""
                  : centsInputValue(tier.maxCostCents)
              }
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  updateTier(
                    tiers.map((t) =>
                      t.id === tier.id ? { ...t, maxCostCents: null } : t,
                    ),
                  );
                  return;
                }
                const cents = parseDollarsToCents(raw);
                if (cents == null) return;
                updateTier(
                  tiers.map((t) =>
                    t.id === tier.id ? { ...t, maxCostCents: cents } : t,
                  ),
                );
              }}
            />
            <input
              className="field-control"
              inputMode="decimal"
              aria-label={`Tier ${index + 1} markup percent`}
              value={String(tier.markupPercent)}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isFinite(n) || n < 0) return;
                updateTier(
                  tiers.map((t) =>
                    t.id === tier.id ? { ...t, markupPercent: n } : t,
                  ),
                );
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              disabled={tiers.length <= 1}
              title={formatTierBand(tier)}
              onClick={() =>
                updateTier(tiers.filter((t) => t.id !== tier.id))
              }
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <div className="choice-row" style={{ marginTop: "0.75rem" }}>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() =>
            updateTier([
              ...tiers,
              {
                id: createPartsMarkupTierId(),
                minCostCents: tiers[tiers.length - 1]?.maxCostCents ?? 0,
                maxCostCents: null,
                markupPercent: 25,
              },
            ])
          }
        >
          Add tier
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() => {
            setEnabled(true);
            updateTier(DEFAULT_PARTS_MARKUP_TIERS.map((t) => ({ ...t })));
          }}
        >
          Reset defaults
        </button>
      </div>
      <p className="field-hint">
        Markup is on cost (5% on a $100 cost → $105 sell). Saving does not
        rewrite existing catalog prices — only new suggestions.
      </p>
    </SectionCard>
  );
}

function QuoteFeePackCard({
  settings,
  flash,
}: {
  settings: WorkspaceSettings;
  flash: (message: string) => void;
}) {
  const [lines, setLines] = useState<QuoteFeePackLine[]>(() =>
    normalizeQuoteFeePackLines(settings.quoteFeePackLines),
  );

  const feePackSyncKey = `${settings.updatedAt}:${JSON.stringify(settings.quoteFeePackLines)}`;
  const [syncedFeePackKey, setSyncedFeePackKey] = useState(feePackSyncKey);
  if (feePackSyncKey !== syncedFeePackKey) {
    setSyncedFeePackKey(feePackSyncKey);
    setLines(normalizeQuoteFeePackLines(settings.quoteFeePackLines));
  }

  function updateLines(next: QuoteFeePackLine[]) {
    setLines(next);
  }

  function save() {
    const missingName = lines.some((line) => !line.name.trim());
    if (missingName) {
      flash("Each fee pack line needs a name");
      return;
    }
    const normalized = normalizeQuoteFeePackLines(lines);
    const zeroCount = zeroRateQuoteFeePackLines(normalized).length;
    saveSettings({ quoteFeePackLines: normalized });
    setLines(normalized);
    if (!normalized.length) {
      flash("Fee pack cleared");
      return;
    }
    flash(
      zeroCount
        ? `Fee pack saved (${normalized.length}) · ${zeroCount} at $0 skipped on Add fee pack`
        : `Fee pack saved (${normalized.length} line${normalized.length === 1 ? "" : "s"})`,
    );
  }

  const zeroRateLines = zeroRateQuoteFeePackLines(lines);
  const hasProcessingFee = lines.some((line) =>
    /processing/i.test(line.name),
  );

  return (
    <SectionCard
      id="quote-fee-pack"
      title="Quote fee pack"
      description="Reusable lines (Labor, Travel, Fuel, Processing) you can add in one click on a quote draft. Not attached automatically to new quotes."
      actions={
        <button type="button" className="btn btn-primary" onClick={save}>
          Save
        </button>
      }
    >
      <div className="quote-fee-pack-lines">
        <div className="quote-fee-pack-head">
          <span>Name</span>
          <span>Type</span>
          <span>Qty</span>
          <span>Rate</span>
          <span />
        </div>
        {lines.length === 0 ? (
          <p className="field-hint">
            No fee pack yet. Load starter fees or add a line, set rates, then
            Save. On a draft quote, use &ldquo;Add fee pack.&rdquo;
          </p>
        ) : (
          lines.map((line, index) => (
            <div key={line.id} className="quote-fee-pack-row">
              <input
                className="field-control"
                aria-label={`Fee pack line ${index + 1} name`}
                placeholder="e.g. Travel Charge"
                value={line.name}
                onChange={(e) => {
                  updateLines(
                    lines.map((row) =>
                      row.id === line.id
                        ? { ...row, name: e.target.value }
                        : row,
                    ),
                  );
                }}
              />
              <select
                className="field-control"
                aria-label={`Fee pack line ${index + 1} type`}
                value={line.itemType}
                onChange={(e) => {
                  const itemType = e.target.value as QuoteFeePackLine["itemType"];
                  updateLines(
                    lines.map((row) =>
                      row.id === line.id ? { ...row, itemType } : row,
                    ),
                  );
                }}
              >
                <option value="labor">Labor</option>
                <option value="material">Material</option>
                <option value="other">Other</option>
              </select>
              <input
                className="field-control"
                inputMode="decimal"
                aria-label={`Fee pack line ${index + 1} quantity`}
                value={String(line.quantity)}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (!Number.isFinite(n) || n <= 0) return;
                  updateLines(
                    lines.map((row) =>
                      row.id === line.id
                        ? {
                            ...row,
                            quantity: Math.round(n * 100) / 100,
                          }
                        : row,
                    ),
                  );
                }}
              />
              <input
                className="field-control"
                inputMode="decimal"
                aria-label={`Fee pack line ${index + 1} rate`}
                value={centsInputValue(line.unitCents)}
                onChange={(e) => {
                  const cents = parseDollarsToCents(e.target.value);
                  if (cents == null) return;
                  updateLines(
                    lines.map((row) =>
                      row.id === line.id ? { ...row, unitCents: cents } : row,
                    ),
                  );
                }}
              />
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() =>
                  updateLines(lines.filter((row) => row.id !== line.id))
                }
              >
                Remove
              </button>
            </div>
          ))
        )}
      </div>
      <div className="choice-row" style={{ marginTop: "0.75rem" }}>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() =>
            updateLines([
              ...lines,
              emptyQuoteFeePackLine({
                id: createQuoteFeePackLineId(),
                name: "",
                itemType: "other",
              }),
            ])
          }
        >
          Add line
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          onClick={() =>
            updateLines(
              STARTER_QUOTE_FEE_PACK_LINES.map((line) => ({ ...line })),
            )
          }
        >
          Load starter fees
        </button>
      </div>
      {zeroRateLines.length > 0 ? (
        <p className="field-hint" role="status">
          {zeroRateLines.length} line
          {zeroRateLines.length === 1 ? "" : "s"} at $0 (
          {zeroRateLines.map((line) => line.name).join(", ")}) — set a rate
          before Add fee pack, or those lines are skipped.
        </p>
      ) : null}
      {hasProcessingFee ? (
        <p className="field-hint">
          Processing Fee: some US states ban, cap, or require disclosure of card
          surcharges — this is not legal advice; confirm your state rules before
          charging customers.
        </p>
      ) : null}
      <p className="field-hint">
        Starter fees start at $0 until you fill rates. Saving does not change
        existing quotes — only the pack available for one-click add.
      </p>
    </SectionCard>
  );
}

export function BusinessTab({ settings }: { settings: WorkspaceSettings }) {
  const router = useRouter();
  const today = useTodayIsoDate();
  const canExportRecords = useCan("action.exportRecords");
  const [toast, setToast] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [businessDraft, setBusinessDraft] = useState<BusinessFields | null>(null);
  const business = businessDraft ?? businessFromSettings(settings);
  const [tradeToAdd, setTradeToAdd] = useState("");
  const [licenseDraft, setLicenseDraft] = useState({
    name: "",
    number: "",
    expires: "",
    details: "",
  });
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceFields | null>(null);
  const [nextNumberEdited, setNextNumberEdited] = useState(false);
  const [highestIssued, setHighestIssued] = useState<number | null>(null);
  const invoiceState = useSyncExternalStore(
    subscribeInvoices,
    getInvoicesSnapshot,
    getServerInvoicesSnapshot,
  );
  useEffect(() => {
    let cancelled = false;
    void loadHighestInvoiceNumber().then((value) => {
      if (!cancelled) setHighestIssued(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const issuedNumbers =
    highestIssued != null
      ? [{ number: highestIssued }]
      : invoiceState.invoices;
  const shownNextInvoiceNumber =
    nextNumberEdited && invoiceDraft
      ? invoiceDraft.nextInvoiceNumber
      : nextInvoiceNumberToShow(settings.nextInvoiceNumber, issuedNumbers);
  const invoice = {
    ...(invoiceDraft ?? invoiceFromSettings(settings)),
    nextInvoiceNumber: shownNextInvoiceNumber,
  };
  /** Labor rate as typed, in dollars ("" = not set). */
  const [laborRateDraft, setLaborRateDraft] = useState<string | null>(null);
  const laborRateText =
    laborRateDraft ??
    (settings.laborRateCents != null ? String(settings.laborRateCents / 100) : "");
  const [quoteDraft, setQuoteDraft] = useState<string | null>(null);
  const quoteTerms = quoteDraft ?? settings.quoteTerms;
  const [contactSlugDraft, setContactSlugDraft] = useState<string | null>(null);
  const [contactSlugError, setContactSlugError] = useState<string | null>(null);
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const shownSlugError =
    contactSlugError ||
    (workspace.saveNotice === CONTACT_FORM_SLUG_TAKEN
      ? CONTACT_FORM_SLUG_TAKEN
      : null);
  const formOrigin =
    typeof window === "undefined" ? "" : window.location.origin;
  const contactSlug = contactSlugDraft ?? settings.contactFormSlug;
  const [buttonColorDraft, setButtonColorDraft] = useState<string | null>(null);
  const buttonColor = buttonColorDraft ?? settings.contactFormButtonColor;

  const availableTrades = useMemo(
    () => INDUSTRIES.filter((industry) => !settings.industries.includes(industry)),
    [settings.industries],
  );

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  async function checkContactFormSlug(
    slug: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const response = await fetch("/api/contact-form/slug", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      const body = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !body.ok) {
        return {
          ok: false,
          error: body.error || "That web address is already taken.",
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not check that address." };
    }
  }

  function saveBusiness() {
    startTransition(() => {
      saveSettings({
        ...business,
        website: normalizeWebsite(business.website),
      });
      setBusinessDraft(null);
      flash("Business profile saved");
    });
  }

  async function onPickLogo(file: File) {
    try {
      const dataUrl = await readImageAsDataUrl(file);
      setBusinessDraft((d) => ({
        ...(d ?? businessFromSettings(settings)),
        logoDataUrl: dataUrl,
      }));
    } catch {
      flash("Upload a PNG, JPEG, or SVG");
    }
  }

  function addIndustry() {
    if (!tradeToAdd) return;
    const industry = tradeToAdd as Industry;
    saveSettings({ industries: [...settings.industries, industry] });
    setTradeToAdd("");
    flash(`${industry} added`);
  }

  function removeIndustry(industry: Industry) {
    const confirmed = window.confirm(
      `Remove ${industry}? Services tagged with this trade will be archived (restored if you add it back).`,
    );
    if (!confirmed) return;
    saveSettings({
      industries: settings.industries.filter((item) => item !== industry),
    });
    flash(`${industry} removed`);
  }

  function addLicense() {
    if (!licenseDraft.name.trim()) {
      flash("Enter a name for the license, certification, or insurance");
      return;
    }
    const entry: LicenseEntry = {
      id: createLicenseId(),
      name: licenseDraft.name.trim(),
      number: licenseDraft.number.trim(),
      expires: licenseDraft.expires,
      details: licenseDraft.details.trim(),
    };
    saveSettings({ licenses: [...settings.licenses, entry] });
    setLicenseDraft({ name: "", number: "", expires: "", details: "" });
    flash("License entry added");
  }

  function removeLicense(id: string) {
    if (!window.confirm("Remove this entry?")) return;
    saveSettings({
      licenses: settings.licenses.filter((item) => item.id !== id),
    });
  }

  function saveInvoice() {
    startTransition(() => {
      if (
        invoice.paymentTerms === "custom" &&
        (invoice.customDueDays < 1 || invoice.customDueDays > 180)
      ) {
        flash("Custom due days must be between 1 and 180");
        return;
      }
      const rateText = laborRateText.trim().replace(/^\$/, "");
      const laborRateCents = rateText ? Math.round(Number(rateText) * 100) : null;
      if (
        laborRateCents !== null &&
        (!Number.isFinite(laborRateCents) || laborRateCents <= 0 || laborRateCents > 1_000_000)
      ) {
        flash("Labor rate must be a dollar amount per hour, like 125");
        return;
      }
      saveSettings({
        ...invoice,
        nextInvoiceNumber: nextNumberEdited
          ? invoice.nextInvoiceNumber
          : settings.nextInvoiceNumber,
        laborRateCents,
      });
      setInvoiceDraft(null);
      setNextNumberEdited(false);
      setLaborRateDraft(null);
      flash("Invoice settings updated");
    });
  }

  function patchBusiness(patch: Partial<BusinessFields>) {
    setBusinessDraft((d) => ({ ...(d ?? businessFromSettings(settings)), ...patch }));
  }

  function patchInvoice(patch: Partial<InvoiceFields>) {
    setInvoiceDraft((d) => ({ ...(d ?? invoiceFromSettings(settings)), ...patch }));
  }

  return (
    <div className="tab-stack">
      {toast ? <Toast>{toast}</Toast> : null}

      {!settings.howItWorksDismissed ? (
        <SectionCard
          id="how-proflow-works"
          title="How Jobsflow works"
          description="Paid FSM for 5–20 crew field businesses — AI ops and connectors, not a free marketplace clone."
          actions={
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                saveSettings({ howItWorksDismissed: true });
                flash("Got it");
              }}
            >
              Got it
            </button>
          }
        >
          <p className="body-copy">
            Your customers stay yours. Connect accounting and a virtual
            receptionist when those slices ship — this page is your workspace
            identity and defaults.
          </p>
        </SectionCard>
      ) : null}

      <SectionCard
        id="bulk-data"
        title="Bulk data"
        description="Bring your existing customer list into Jobsflow — spreadsheet, CSV, or a photo of a list."
      >
        <LinkRow
          title="Import customers"
          subtitle="CSV, photo of a list, or PDF — review rows before they become Leads."
          actionLabel="Import"
          onClick={() => router.push("/customers/import")}
        />
      </SectionCard>

      <SectionCard
        id="business-profile"
        title="Business Profile"
        description="Contact details and logo that appear on invoices and customer-facing communications."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={saveBusiness}
            disabled={isPending}
          >
            {isPending ? "Saving…" : "Save"}
          </button>
        }
      >
        <FilePicker
          label="Choose logo"
          accept="image/png,image/jpeg,image/svg+xml"
          previewUrl={business.logoDataUrl}
          initials={initialsFromName(business.businessName)}
          variant="logo"
          onPick={onPickLogo}
          onRemove={() => {
            patchBusiness({ logoDataUrl: null });
            saveSettings({ logoDataUrl: null });
            flash("Logo removed");
          }}
        />
        <div className="fields fields-tight">
          <Field label="Business name">
            <TextInput
              value={business.businessName}
              required
              onChange={(businessName) => patchBusiness({ businessName })}
            />
          </Field>
          <Field
            label="Business address"
            hint="Also biases address suggestions toward your service area."
          >
            <TextInput
              value={business.businessAddress}
              onChange={(businessAddress) => patchBusiness({ businessAddress })}
            />
          </Field>
          <Field label="Phone">
            <TextInput
              type="tel"
              value={business.businessPhone}
              onChange={(businessPhone) => patchBusiness({ businessPhone })}
            />
          </Field>
          <Field label="Email">
            <TextInput
              type="email"
              value={business.businessEmail}
              onChange={(businessEmail) => patchBusiness({ businessEmail })}
            />
          </Field>
          <Field
            label="Website"
            hint="Bare domains get https://; tracking params are stripped on save."
          >
            <TextInput
              value={business.website}
              placeholder="edwardshvac.demo"
              onChange={(website) => patchBusiness({ website })}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        id="licenses"
        title="Licenses, Certifications, & Insurance"
        description="Shown on your contact form, quotes, invoices, and service reports."
      >
        <div className="stack-list">
          {settings.licenses.map((entry) => {
            const expired = Boolean(entry.expires) && entry.expires < today;
            return (
              <div key={entry.id} className="stack-item">
                <div>
                  <p className="link-title">
                    {entry.name}
                    {expired ? <span className="badge badge-warn">Expired</span> : null}
                  </p>
                  <p className="link-sub">
                    {[entry.number, entry.expires ? `Expires ${entry.expires}` : null, entry.details]
                      .filter(Boolean)
                      .join(" · ") || "No extra details"}
                    {expired ? " · Hidden from customers" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => removeLicense(entry.id)}
                >
                  Remove
                </button>
              </div>
            );
          })}
        </div>
        <div className="fields fields-tight">
          <Field label="Name">
            <TextInput
              value={licenseDraft.name}
              onChange={(name) => setLicenseDraft((d) => ({ ...d, name }))}
              placeholder="General liability insurance"
            />
          </Field>
          <div className="chip-row">
            {LICENSE_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="chip"
                onClick={() => setLicenseDraft((d) => ({ ...d, name: suggestion }))}
              >
                {suggestion}
              </button>
            ))}
          </div>
          <div className="field-grid-2">
            <Field label="Number">
              <TextInput
                value={licenseDraft.number}
                onChange={(number) => setLicenseDraft((d) => ({ ...d, number }))}
              />
            </Field>
            <Field label="Expires">
              <TextInput
                type="date"
                value={licenseDraft.expires}
                onChange={(expires) => setLicenseDraft((d) => ({ ...d, expires }))}
              />
            </Field>
          </div>
          <Field label="Details">
            <TextInput
              value={licenseDraft.details}
              onChange={(details) => setLicenseDraft((d) => ({ ...d, details }))}
              placeholder="Insurer or coverage amount"
            />
          </Field>
        </div>
        <button type="button" className="btn btn-primary" onClick={addLicense}>
          Add
        </button>
      </SectionCard>

      <SectionCard
        id="manage-industries"
        title="Manage Industries"
        description="Add or remove the trades you do. Adding a trade changes nothing until you tag a service."
      >
        <div className="stack-list">
          {settings.industries.length === 0 ? (
            <p className="body-copy">No industries yet — add a trade below.</p>
          ) : (
            settings.industries.map((industry) => (
              <div key={industry} className="stack-item">
                <div>
                  <p className="link-title">{industry}</p>
                  <p className="link-sub">Your industries</p>
                </div>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  onClick={() => removeIndustry(industry)}
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
        <div className="inline-add">
          <SelectInput
            value={tradeToAdd}
            onChange={setTradeToAdd}
            options={[
              { value: "", label: "Add a trade…" },
              ...availableTrades.map((industry) => ({
                value: industry,
                label: industry,
              })),
            ]}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={addIndustry}
            disabled={!tradeToAdd}
          >
            Add trade
          </button>
        </div>
      </SectionCard>

      <SectionCard
        id="contact-form"
        title="Contact Form"
        description="Branded Request service form — share its link or QR anywhere."
      >
        <Field
          label="Form URL"
          hint="Letters, numbers, and dashes only. Changing the slug warns that old links forward for 30 days."
        >
          <div className="slug-row">
            <span className="slug-prefix">/f/</span>
            <TextInput
              value={contactSlug}
              onChange={(value) => {
                setContactSlugError(null);
                setContactSlugDraft(value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              }}
            />
          </div>
          {shownSlugError ? <p className="form-error">{shownSlugError}</p> : null}
        </Field>
        <div className="inline-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void (async () => {
                const nextSlug = contactSlug || settings.contactFormSlug;
                if (settings.contactFormEnabled) {
                  const allowed = await checkContactFormSlug(nextSlug);
                  if (!allowed.ok) {
                    setContactSlugError(allowed.error);
                    return;
                  }
                }
                saveSettings({ contactFormSlug: nextSlug });
                setContactSlugError(null);
                flash("Form URL saved");
              })();
            }}
          >
            Save URL
          </button>
        </div>
        <ToggleRow
          label="Enable contact form"
          description={
            settings.contactFormEnabled
              ? "Your form is on"
              : "Your form is off — only lead count shows while disabled"
          }
          checked={settings.contactFormEnabled}
          onChange={(contactFormEnabled) => {
            void (async () => {
              if (contactFormEnabled && !contactSlug.trim()) {
                flash("Choose a form URL first");
                return;
              }
              if (contactFormEnabled) {
                const allowed = await checkContactFormSlug(
                  contactSlug || settings.contactFormSlug,
                );
                if (!allowed.ok) {
                  setContactSlugError(allowed.error);
                  return;
                }
              }
              saveSettings({
                contactFormEnabled,
                contactFormSlug: contactSlug || settings.contactFormSlug,
              });
              setContactSlugError(null);
              flash(contactFormEnabled ? "Your form is on" : "Your form is off");
            })();
          }}
        />
        {settings.contactFormEnabled ? (
          <>
            <p className="body-copy">
              {settings.contactFormServicesShown} of {settings.contactFormServicesTotal}{" "}
              services show ·{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => flash("Service catalog opens with Services MVP")}
              >
                My services
              </button>
            </p>
            <Field label="Shareable link">
              <div className="inline-add">
                <TextInput
                  value={`${formOrigin}/f/${settings.contactFormSlug}`}
                  onChange={() => undefined}
                  disabled
                />
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={async () => {
                    const link = `${window.location.origin}/f/${settings.contactFormSlug}`;
                    await navigator.clipboard.writeText(link);
                    flash("Copied");
                  }}
                >
                  Copy
                </button>
              </div>
            </Field>
            <div className="qr-box">
              <p className="link-title">QR code</p>
              <p className="link-sub">Scan to preview · Download as JPG or SVG (stub)</p>
              <div className="qr-placeholder" aria-hidden="true">
                ▦▦▦
              </div>
              <div className="inline-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => flash("QR copied (stub)")}
                >
                  Copy QR
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => flash("QR download (stub)")}
                >
                  Download
                </button>
              </div>
            </div>
            <Field label="Embed code">
              <TextArea
                rows={3}
                value={`<iframe src="${formOrigin}/f/${settings.contactFormSlug}" title="Request service"></iframe>`}
                onChange={() => undefined}
              />
            </Field>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `<iframe src="${window.location.origin}/f/${settings.contactFormSlug}" title="Request service"></iframe>`,
                );
                flash("Copied");
              }}
            >
              Copy embed
            </button>
            <Field label="Button color">
              <div className="color-row">
                <input
                  type="color"
                  value={buttonColor}
                  onChange={(event) => {
                    const contactFormButtonColor = event.target.value;
                    setButtonColorDraft(contactFormButtonColor);
                    saveSettings({ contactFormButtonColor });
                  }}
                />
                <TextInput
                  value={buttonColor}
                  onChange={(value) => {
                    setButtonColorDraft(value);
                    if (/^#[0-9A-Fa-f]{6}$/.test(value)) {
                      saveSettings({ contactFormButtonColor: value });
                      setButtonColorDraft(null);
                    }
                  }}
                />
              </div>
            </Field>
          </>
        ) : null}
        <button
          type="button"
          className="text-link"
          onClick={() => flash("Leads filter opens with customers MVP")}
        >
          {settings.contactFormLeadsReceived} leads received via this form
        </button>
      </SectionCard>

      <SectionCard
        id="invoice-settings"
        title="Invoice Settings"
        description="What an invoice looks like to your customer. Same card also lives under Payments."
        actions={
          <button type="button" className="btn btn-primary" onClick={saveInvoice}>
            Save
          </button>
        }
      >
        <div className="fields fields-tight">
          <Field
            label="Labor rate ($/hr)"
            hint={
              settings.laborRateCents == null
                ? "Required for time & materials invoices — they're blocked until you set it. Customers can have their own rate."
                : "Billed on time & materials invoices. A customer's own rate overrides it."
            }
          >
            <TextInput
              type="number"
              value={laborRateText}
              onChange={(value) => setLaborRateDraft(value)}
            />
          </Field>
          <Field label="Payment terms">
            <SelectInput
              value={invoice.paymentTerms}
              onChange={(value) =>
                patchInvoice({ paymentTerms: value as PaymentTerms })
              }
              options={[
                { value: "upon_receipt", label: "Upon receipt" },
                { value: "net_7", label: "Net 7" },
                { value: "net_15", label: "Net 15" },
                { value: "net_30", label: "Net 30" },
                { value: "custom", label: "Custom" },
              ]}
            />
          </Field>
          {invoice.paymentTerms === "custom" ? (
            <Field label="Custom due days" hint="1–180 days after send.">
              <TextInput
                type="number"
                value={String(invoice.customDueDays)}
                onChange={(value) =>
                  patchInvoice({ customDueDays: Number(value) || 0 })
                }
              />
            </Field>
          ) : null}
          <Field
            label="Next invoice number"
            hint={`Your next invoice will be #${String(invoice.nextInvoiceNumber).padStart(5, "0")}.`}
          >
            <TextInput
              type="number"
              value={String(invoice.nextInvoiceNumber)}
              onChange={(value) => {
                setNextNumberEdited(true);
                patchInvoice({ nextInvoiceNumber: Number(value) || 1 });
              }}
            />
          </Field>
        </div>
        <ToggleRow
          label="Charge a late fee automatically"
          checked={invoice.lateFeeEnabled}
          onChange={(lateFeeEnabled) => patchInvoice({ lateFeeEnabled })}
        />
        {invoice.lateFeeEnabled ? (
          <div className="field-grid-2">
            <Field label="Late fee %">
              <TextInput
                type="number"
                value={String(invoice.lateFeePercent)}
                onChange={(value) =>
                  patchInvoice({ lateFeePercent: Number(value) || 0 })
                }
              />
            </Field>
            <Field label="Days after the due date">
              <TextInput
                type="number"
                value={String(invoice.lateFeeGraceDays)}
                onChange={(value) =>
                  patchInvoice({ lateFeeGraceDays: Number(value) || 0 })
                }
              />
            </Field>
          </div>
        ) : null}
        <ToggleRow
          label="Show overdue status to customers"
          description="Customers see the due date and past-due wording."
          checked={invoice.showOverdueToCustomers}
          onChange={(showOverdueToCustomers) =>
            patchInvoice({ showOverdueToCustomers })
          }
        />
        <div className="subhead">Service ratings</div>
        <ToggleRow
          label="Require service rating before paying"
          checked={invoice.requireRatingBeforePay}
          onChange={(requireRatingBeforePay) =>
            patchInvoice({ requireRatingBeforePay })
          }
        />
        <Field label="Tips">
          <SelectInput
            value={invoice.tipMode}
            onChange={(value) => patchInvoice({ tipMode: value as TipMode })}
            options={[
              { value: "off", label: "Don't ask for a tip" },
              { value: "suggested", label: "Suggested percentages" },
              { value: "custom_only", label: "Custom amount only" },
            ]}
          />
        </Field>
      </SectionCard>

      <SectionCard
        id="quote-terms"
        title="Quote terms"
        description="Terms attached to every new quote. Saving affects future quotes only."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              saveSettings({ quoteTerms });
              setQuoteDraft(null);
              flash("Quote terms saved");
            }}
          >
            Save
          </button>
        }
      >
        <Field label="Terms">
          <TextArea value={quoteTerms} onChange={setQuoteDraft} rows={6} />
        </Field>
        <p className="field-hint">
          Sample wording is a starting point, not legal advice — have a
          professional review your terms before you rely on them.
        </p>
      </SectionCard>

      <QuoteFeePackCard settings={settings} flash={flash} />

      <SectionCard
        id="scheduling"
        title="Scheduling"
        description="Timezone, overdue timing, and route optimization behavior for your team."
      >
        <Field label="Timezone">
          <SelectInput
            value={settings.timezone}
            onChange={(timezone) => {
              saveSettings({ timezone });
              flash("Timezone updated");
            }}
            options={TIMEZONE_OPTIONS.map((timezone) => ({
              value: timezone,
              label: timezone,
            }))}
          />
        </Field>
        <Field
          label="Mark visits Overdue at"
          hint="A visit still scheduled at this time on its date shows as Overdue everywhere. Midnight means the end of the visit's day."
        >
          <SelectInput
            value={settings.overdueAt}
            onChange={(value) => {
              const overdueAt = value as OverdueAt;
              saveSettings({ overdueAt });
              const label =
                OVERDUE_AT_OPTIONS.find((item) => item.value === overdueAt)?.label ??
                overdueAt;
              flash(`Visits now show as Overdue at ${label}`);
            }}
            options={OVERDUE_AT_OPTIONS.map((item) => ({
              value: item.value,
              label: item.label,
            }))}
          />
        </Field>
        <div className="subhead">Drive time buffer</div>
        <p className="body-copy">
          Pads estimated drive times to account for traffic or delays.
        </p>
        <div className="choice-row">
          {(
            [
              ["none", "None"],
              ["25", "Add 25%"],
              ["50", "Add 50%"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`choice-pill${settings.driveTimeBuffer === value ? " is-selected" : ""}`}
              onClick={() => {
                if (settings.driveTimeBuffer === value) return;
                const ok = window.confirm(
                  `Change the drive time buffer to ${label}?\nThis changes the times Jobsflow suggests from now on. It won't move anything already booked.`,
                );
                if (!ok) return;
                saveSettings({ driveTimeBuffer: value });
                flash(`Drive time buffer: ${label}`);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <ToggleRow
          label="Optimize my routes automatically"
          description="Automatically reorders stops when jobs are added or updated to minimize drive time. Pinned stops will not be moved. Multi-crew schedules may reassign jobs between crews."
          checked={settings.autoOptimizeRoutes}
          onChange={(autoOptimizeRoutes) => {
            saveSettings({ autoOptimizeRoutes });
            flash(
              autoOptimizeRoutes
                ? "Automatic route optimization on"
                : "Automatic route optimization off",
            );
          }}
        />
        <ToggleRow
          label="Show upcoming visits on customer pages"
          description="Displays scheduled visit dates to customers in their portal. Arrival times remain hidden."
          checked={settings.showUpcomingVisitsOnCustomerPages}
          onChange={(showUpcomingVisitsOnCustomerPages) =>
            saveSettings({ showUpcomingVisitsOnCustomerPages })
          }
        />
      </SectionCard>

      <SectionCard
        id="materials"
        title="Materials"
        description="One list of the materials your crews use, each with a unit and optional price."
      >
        <LinkRow
          title={`${settings.materialsCount} materials`}
          subtitle="Open the material library"
          actionLabel="Open"
          onClick={() => flash("Material library ships with services MVP")}
        />
      </SectionCard>

      <SectionCard
        id="custom-fields"
        title="Custom fields"
        description="Shop-defined extras on customers, jobs, and quotes — account numbers, PO numbers, gate codes, and the like."
      >
        <LinkRow
          title="Manage custom fields"
          subtitle="Define fields once; fill values on each record"
          actionLabel="Open"
          onClick={() => router.push("/custom-fields")}
        />
      </SectionCard>

      <PartsMarkupCard settings={settings} flash={flash} />

      <SectionCard
        id="customer-messages"
        title="Customer messages"
        description="Choose who sends invoices, service reports, job scheduled and on-my-way updates."
      >
        <ToggleRow
          label="Jobsflow sends customer messages on my behalf"
          description={
            settings.proflowSendsCustomerMessages
              ? "Jobsflow will send your customer messages."
              : "You'll send customer messages from your phone."
          }
          checked={settings.proflowSendsCustomerMessages}
          onChange={(proflowSendsCustomerMessages) => {
            saveSettings({ proflowSendsCustomerMessages });
            flash(
              proflowSendsCustomerMessages
                ? "Jobsflow will send your customer messages."
                : "You'll send customer messages from your phone.",
            );
          }}
        />
      </SectionCard>

      <NotifyPanel settings={settings} flash={flash} />

      <SectionCard
        id="customer-texts"
        title="Customer texts"
        description="Customize default text messages sent to customers."
      >
        <LinkRow
          title="Message templates"
          subtitle={`${settings.messageTemplatesCustomized} of ${settings.messageTemplatesTotal} customized`}
          actionLabel="Open"
          onClick={() => flash("Message templates open with messaging MVP")}
        />
      </SectionCard>

      <SectionCard
        id="export-records"
        title="Export your records"
        description="Download your customer book (contacts + sites) as CSV. Owner and admin only."
      >
        <LinkRow
          title="Download customer book"
          subtitle={
            canExportRecords
              ? "CSV with one row per site — contacts, tags, and site details"
              : "Owner or admin only"
          }
          actionLabel="Export"
          disabled={!canExportRecords}
          onClick={() => {
            if (!canExportRecords) {
              flash("Owner or admin only");
              return;
            }
            void (async () => {
              try {
                await loadCustomerBookJobs();
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : error &&
                        typeof error === "object" &&
                        "message" in error &&
                        typeof error.message === "string"
                      ? error.message
                      : "";
                flash(
                  message ||
                    "Could not load jobs. Customer book was not downloaded.",
                );
                return;
              }
              const { customers } = getCustomersSnapshot();
              const result = downloadCustomerBookCsv(customers);
              if (!result.ok) {
                flash(result.reason);
                return;
              }
              if (result.customerCount === 0) {
                flash("Downloaded empty customer book CSV");
                return;
              }
              flash(
                `Downloaded ${result.customerCount} customer${
                  result.customerCount === 1 ? "" : "s"
                } (${result.rowCount} row${result.rowCount === 1 ? "" : "s"})`,
              );
            })();
          }}
        />
      </SectionCard>

      <SectionCard
        id="delete-business"
        title="Delete Business"
        description="Owner-only destructive action. Stubbed until auth + multi-tenant are real."
      >
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => flash("Delete business requires owner confirmation later")}
        >
          Delete business
        </button>
      </SectionCard>
    </div>
  );
}
