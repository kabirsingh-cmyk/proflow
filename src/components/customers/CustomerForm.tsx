"use client";

import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SiteEditorDialog } from "@/components/customers/SiteEditorDialog";
import { TagsEditor } from "@/components/customers/TagsEditor";
import { AddressAutocomplete } from "@/components/places/AddressAutocomplete";
import type { ResolvedAddress } from "@/lib/google/places";
import {
  createId,
  displayName,
  emptyCustomer,
  emptySite,
  formatPhone,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  mergeSuggestedTags,
  normalizeSiteRoles,
  reorderSites,
  setSiteAsBilling,
  setSiteAsPrimary,
  siteAccessSummary,
  siteAddress,
  siteKindLabel,
  siteTitle,
  subscribeCustomers,
  suggestedTagsFor,
  upsertCustomer,
  type AdditionalContact,
  type ContactPreference,
  type Customer,
  type CustomerType,
  type DeliveryPreference,
  type Site,
} from "@/lib/customers";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
  type PaymentTerms,
} from "@/lib/settings";

export function CustomerForm({
  initial,
  mode,
}: {
  initial?: Customer;
  mode: "create" | "edit";
}) {
  const router = useRouter();
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const industries = settings.industries;
  const shopLaborRateCents = settings.laborRateCents;

  const [draft, setDraft] = useState<Customer>(
    initial ?? {
      ...emptyCustomer(industries),
      sites: [emptySite({ isBilling: true, isPrimary: true })],
    },
  );
  const [includeSite, setIncludeSite] = useState((initial?.sites.length ?? 1) > 0);
  const [customerNote, setCustomerNote] = useState("");
  /** Labor rate override as typed, in dollars ("" = use the shop rate). */
  const [laborRateText, setLaborRateText] = useState(
    initial?.laborRateCents != null ? String(initial.laborRateCents / 100) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);

  const createSite = draft.sites[0] ?? emptySite({ isBilling: true, isPrimary: true });
  const suggestions = useMemo(
    () => suggestedTagsFor(draft.customerType, industries),
    [draft.customerType, industries],
  );
  const editingSite =
    editingSiteId == null
      ? null
      : (draft.sites.find((site) => site.id === editingSiteId) ?? null);

  function patchCreateSite(patch: Partial<Site>) {
    setDraft((current) => {
      const existing =
        current.sites[0] ?? emptySite({ isBilling: true, isPrimary: true });
      return {
        ...current,
        sites: [{ ...existing, ...patch }],
      };
    });
  }

  function setCustomerType(customerType: CustomerType) {
    setDraft((current) => ({
      ...current,
      customerType,
      deliveryPreference:
        customerType === "commercial" ? "email" : current.deliveryPreference,
      tags: mergeSuggestedTags(
        current.tags.filter(
          (tag) => tag !== "Residential" && tag !== "Commercial",
        ),
        suggestedTagsFor(customerType, industries),
      ),
    }));
  }

  function openCreateSite() {
    setEditingSiteId(null);
    setEditorOpen(true);
  }

  function openEditSite(siteId: string) {
    setEditingSiteId(siteId);
    setEditorOpen(true);
  }

  function applySites(sites: Site[]) {
    setDraft((current) => ({
      ...current,
      sites: normalizeSiteRoles(sites),
    }));
  }

  function handleSaveSite(site: Site) {
    const exists = draft.sites.some((item) => item.id === site.id);
    let nextSites = exists
      ? draft.sites.map((item) => (item.id === site.id ? site : item))
      : [...draft.sites, site];
    if (site.isPrimary) nextSites = setSiteAsPrimary(nextSites, site.id);
    if (site.isBilling) nextSites = setSiteAsBilling(nextSites, site.id);
    applySites(nextSites);
    setEditorOpen(false);
    setEditingSiteId(null);
  }

  function handleDeleteSite() {
    if (!editingSiteId) return;
    applySites(draft.sites.filter((site) => site.id !== editingSiteId));
    setEditorOpen(false);
    setEditingSiteId(null);
  }

  function moveSite(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= draft.sites.length) return;
    applySites(reorderSites(draft.sites, index, target));
  }

  function onSubmit(event: FormEvent, createAnother: boolean) {
    event.preventDefault();
    if (
      !draft.companyName.trim() &&
      !draft.firstName.trim() &&
      !draft.lastName.trim()
    ) {
      setError("Enter a company name or at least a first or last name.");
      return;
    }
    const rateText = laborRateText.trim().replace(/^\$/, "");
    const laborRateCents = rateText ? Math.round(Number(rateText) * 100) : null;
    if (
      laborRateCents !== null &&
      (!Number.isFinite(laborRateCents) || laborRateCents <= 0 || laborRateCents > 1_000_000)
    ) {
      setError("Labor rate must be a dollar amount per hour, like 125 — or leave it blank.");
      return;
    }

    startTransition(() => {
      const now = new Date().toISOString();
      const sitesForCreate = includeSite
        ? normalizeSiteRoles([
            {
              ...createSite,
              name: createSite.name.trim() || siteKindLabel(createSite.kind),
              line1: createSite.line1.trim(),
              line2: createSite.line2.trim(),
              city: createSite.city.trim(),
              state: createSite.state.trim(),
              zip: createSite.zip.trim(),
              accessNotes: createSite.accessNotes.trim(),
              note: createSite.note.trim(),
              isPrimary: true,
              isBilling: true,
            },
          ])
        : [];

      const next: Customer = {
        ...draft,
        companyName: draft.companyName.trim(),
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        phone: formatPhone(draft.phone),
        email: draft.email.trim(),
        extraPhones: (draft.extraPhones ?? [])
          .map((value) => formatPhone(value))
          .filter(Boolean),
        extraEmails: (draft.extraEmails ?? [])
          .map((value) => value.trim())
          .filter(Boolean),
        additionalContacts: (draft.additionalContacts ?? [])
          .map((contact) => ({
            ...contact,
            name: contact.name.trim(),
            role: contact.role.trim(),
            phone: formatPhone(contact.phone),
            email: contact.email.trim(),
          }))
          .filter(
            (contact) =>
              contact.name || contact.phone || contact.email || contact.role,
          ),
        parentCustomerId: draft.parentCustomerId || null,
        billToParent: Boolean(draft.parentCustomerId && draft.billToParent),
        cardOnFile:
          draft.cardOnFile?.last4 && draft.cardOnFile.last4.replace(/\D/g, "").length === 4
            ? {
                brand: draft.cardOnFile.brand.trim() || "Card",
                last4: draft.cardOnFile.last4.replace(/\D/g, "").slice(-4),
                expMonth: draft.cardOnFile.expMonth,
                expYear: draft.cardOnFile.expYear,
              }
            : null,
        tags: draft.tags,
        laborRateCents,
        updatedAt: now,
        createdAt: mode === "create" ? now : draft.createdAt,
        sites:
          mode === "create"
            ? sitesForCreate
            : normalizeSiteRoles(draft.sites),
        notes:
          mode === "create" && customerNote.trim()
            ? [
                {
                  id: `note-${Math.random().toString(36).slice(2, 8)}`,
                  body: customerNote.trim(),
                  createdAt: now,
                  scope: "customer",
                  siteId: null,
                },
              ]
            : draft.notes,
      };

      upsertCustomer(next);
      if (createAnother) {
        setDraft({
          ...emptyCustomer(industries),
          sites: [emptySite({ isBilling: true, isPrimary: true })],
        });
        setCustomerNote("");
        setLaborRateText("");
        setIncludeSite(true);
        setError(null);
        return;
      }
      router.push(`/customers/${next.id}`);
    });
  }

  return (
    <form className="tab-stack" onSubmit={(event) => onSubmit(event, false)}>
      <section className="panel settings-panel">
        <div className="panel-head panel-head-spread">
          <div>
            <h2>{mode === "create" ? "Add customer" : "Edit customer"}</h2>
            <p>Company and/or contact name · phone and email optional.</p>
          </div>
        </div>
        {error ? <p className="form-error">{error}</p> : null}

        <div className="field">
          <span className="field-label">Customer type</span>
          <div className="choice-row">
            {(
              [
                ["commercial", "Commercial"],
                ["residential", "Residential"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`choice-pill${draft.customerType === value ? " is-selected" : ""}`}
                onClick={() => setCustomerType(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">Company / account</span>
          <input
            className="field-control"
            value={draft.companyName}
            placeholder="Ortiz Facilities Group"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                companyName: event.target.value,
              }))
            }
          />
        </label>

        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">Contact first name</span>
            <input
              className="field-control"
              value={draft.firstName}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  firstName: event.target.value,
                }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Contact last name</span>
            <input
              className="field-control"
              value={draft.lastName}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  lastName: event.target.value,
                }))
              }
            />
          </label>
        </div>
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">Phone</span>
            <input
              className="field-control"
              value={draft.phone}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  phone: event.target.value,
                }))
              }
              onBlur={() =>
                setDraft((current) => ({
                  ...current,
                  phone: formatPhone(current.phone),
                }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Email</span>
            <input
              className="field-control"
              type="email"
              value={draft.email}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  email: event.target.value,
                }))
              }
            />
          </label>
        </div>
        <label className="field">
          <span className="field-label">More phones</span>
          <input
            className="field-control"
            value={(draft.extraPhones ?? []).join(", ")}
            placeholder="Separate extra numbers with commas"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                extraPhones: event.target.value
                  .split(",")
                  .map((value) => value.trim()),
              }))
            }
          />
        </label>
        <label className="field">
          <span className="field-label">More emails</span>
          <input
            className="field-control"
            value={(draft.extraEmails ?? []).join(", ")}
            placeholder="Separate extra emails with commas"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                extraEmails: event.target.value
                  .split(",")
                  .map((value) => value.trim()),
              }))
            }
          />
        </label>
        <div className="field">
          <span className="field-label">Additional contacts</span>
          {(draft.additionalContacts ?? []).map((contact, index) => (
            <div key={contact.id} className="field-grid-2">
              <input
                className="field-control"
                placeholder="Name"
                value={contact.name}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    additionalContacts: (current.additionalContacts ?? []).map(
                      (item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, name: event.target.value }
                          : item,
                    ),
                  }))
                }
              />
              <input
                className="field-control"
                placeholder="Role"
                value={contact.role}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    additionalContacts: (current.additionalContacts ?? []).map(
                      (item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, role: event.target.value }
                          : item,
                    ),
                  }))
                }
              />
              <input
                className="field-control"
                placeholder="Phone"
                value={contact.phone}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    additionalContacts: (current.additionalContacts ?? []).map(
                      (item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, phone: event.target.value }
                          : item,
                    ),
                  }))
                }
              />
              <input
                className="field-control"
                placeholder="Email"
                value={contact.email}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    additionalContacts: (current.additionalContacts ?? []).map(
                      (item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, email: event.target.value }
                          : item,
                    ),
                  }))
                }
              />
            </div>
          ))}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              setDraft((current) => ({
                ...current,
                additionalContacts: [
                  ...(current.additionalContacts ?? []),
                  {
                    id: createId("ctc"),
                    name: "",
                    role: "",
                    phone: "",
                    email: "",
                  } satisfies AdditionalContact,
                ],
              }))
            }
          >
            Add contact
          </button>
        </div>
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">Payment terms</span>
            <select
              className="field-control"
              value={draft.paymentTerms ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  paymentTerms: (event.target.value || null) as PaymentTerms | null,
                }))
              }
            >
              <option value="">Same as shop</option>
              <option value="upon_receipt">Upon receipt</option>
              <option value="net_7">Net 7</option>
              <option value="net_15">Net 15</option>
              <option value="net_30">Net 30</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          {draft.paymentTerms === "custom" ? (
            <label className="field">
              <span className="field-label">Custom due days</span>
              <input
                className="field-control"
                type="number"
                min="0"
                value={draft.customDueDays ?? ""}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    customDueDays: event.target.value
                      ? Number(event.target.value)
                      : null,
                  }))
                }
              />
            </label>
          ) : null}
          <label className="field">
            <span className="field-label">Parent account</span>
            <select
              className="field-control"
              value={draft.parentCustomerId ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  parentCustomerId: event.target.value || null,
                  billToParent: event.target.value
                    ? current.billToParent
                    : false,
                }))
              }
            >
              <option value="">None</option>
              {customersState.customers
                .filter((customer) => customer.id !== draft.id && !customer.archived)
                .map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {displayName(customer)}
                  </option>
                ))}
            </select>
          </label>
          {draft.parentCustomerId ? (
            <label className="field">
              <span className="field-label">Bill the parent</span>
              <select
                className="field-control"
                value={draft.billToParent ? "yes" : "no"}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    billToParent: event.target.value === "yes",
                  }))
                }
              >
                <option value="no">Bill this customer</option>
                <option value="yes">Bill the parent</option>
              </select>
            </label>
          ) : null}
        </div>
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">Card on file</span>
            <input
              className="field-control"
              placeholder="Brand"
              value={draft.cardOnFile?.brand ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  cardOnFile: {
                    brand: event.target.value,
                    last4: current.cardOnFile?.last4 ?? "",
                    expMonth: current.cardOnFile?.expMonth ?? 0,
                    expYear: current.cardOnFile?.expYear ?? 0,
                  },
                }))
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Last 4</span>
            <input
              className="field-control"
              inputMode="numeric"
              maxLength={4}
              value={draft.cardOnFile?.last4 ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  cardOnFile: {
                    brand: current.cardOnFile?.brand ?? "",
                    last4: event.target.value,
                    expMonth: current.cardOnFile?.expMonth ?? 0,
                    expYear: current.cardOnFile?.expYear ?? 0,
                  },
                }))
              }
            />
          </label>
        </div>
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">Contact preference</span>
            <select
              className="field-control"
              value={draft.contactPreference ?? ""}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  contactPreference: (event.target.value ||
                    null) as ContactPreference,
                }))
              }
            >
              <option value="">No preference</option>
              <option value="calls">Prefers calls</option>
              <option value="text">Prefers text</option>
              <option value="none">No preference</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Invoices &amp; reports</span>
            <select
              className="field-control"
              value={draft.deliveryPreference}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  deliveryPreference: event.target.value as DeliveryPreference,
                }))
              }
            >
              <option value="text">By text</option>
              <option value="email">By email</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Labor rate ($/hr)</span>
            <input
              className="field-control"
              type="number"
              min="0"
              step="0.01"
              placeholder={
                shopLaborRateCents != null
                  ? `Shop rate: ${shopLaborRateCents / 100}`
                  : "Shop rate not set"
              }
              value={laborRateText}
              onChange={(event) => setLaborRateText(event.target.value)}
            />
            <span className="field-hint">
              Leave blank to use the shop rate. Set it for contract or negotiated pricing.
            </span>
          </label>
        </div>

        <div className="field">
          <span className="field-label">Tags</span>
          <p className="field-hint">
            Auto-suggested from customer type and your business industries —
            edit freely.
          </p>
          <TagsEditor
            tags={draft.tags}
            suggestions={suggestions}
            onChange={(tags) => setDraft((current) => ({ ...current, tags }))}
          />
        </div>
      </section>

      {mode === "create" ? (
        <section className="panel settings-panel">
          <div className="toggle-row" style={{ borderTop: "none", paddingTop: 0 }}>
            <div>
              <p className="toggle-label">Also create a site</p>
              <p className="toggle-desc">
                Job location with typed nickname — Residence, Condo, Rental,
                Commercial, or Retail.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeSite}
              className={`toggle${includeSite ? " is-on" : ""}`}
              onClick={() => setIncludeSite((value) => !value)}
            >
              <span className="toggle-knob">{includeSite ? "✓" : "✕"}</span>
            </button>
          </div>

          {includeSite ? (
            <div className="fields fields-tight site-create-inline">
              <div className="field">
                <span className="field-label">Type</span>
                <div className="chip-row site-kind-row">
                  {(
                    [
                      "residence",
                      "condo",
                      "rental",
                      "commercial",
                      "retail",
                      "other",
                    ] as const
                  ).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={`chip${createSite.kind === kind ? " is-selected" : ""}`}
                      onClick={() => patchCreateSite({ kind })}
                    >
                      {siteKindLabel(kind)}
                    </button>
                  ))}
                </div>
              </div>
              <label className="field">
                <span className="field-label">Nickname</span>
                <input
                  className="field-control"
                  value={createSite.name}
                  placeholder="Primary Residence · HQ · Unit B"
                  onChange={(event) =>
                    patchCreateSite({ name: event.target.value })
                  }
                />
              </label>
              <AddressAutocomplete
                label="Address line 1"
                value={createSite.line1}
                placeholder="Start typing a street address…"
                onChange={(line1) =>
                  patchCreateSite({
                    line1,
                    lat: null,
                    lng: null,
                    placeId: null,
                  })
                }
                onResolved={(place: ResolvedAddress) =>
                  patchCreateSite({
                    line1: place.line1 || place.formattedAddress,
                    line2: place.line2 || undefined,
                    city: place.city,
                    state: place.state,
                    zip: place.zip,
                    country: place.country || "US",
                    lat: place.lat,
                    lng: place.lng,
                    placeId: place.placeId,
                  })
                }
              />
              <div className="field-grid-3">
                <label className="field">
                  <span className="field-label">City</span>
                  <input
                    className="field-control"
                    value={createSite.city}
                    onChange={(event) =>
                      patchCreateSite({ city: event.target.value })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label">State</span>
                  <input
                    className="field-control"
                    value={createSite.state}
                    onChange={(event) =>
                      patchCreateSite({ state: event.target.value })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label">ZIP</span>
                  <input
                    className="field-control"
                    value={createSite.zip}
                    onChange={(event) =>
                      patchCreateSite({ zip: event.target.value })
                    }
                  />
                </label>
              </div>
              {createSite.lat != null && createSite.lng != null ? (
                <p className="field-hint">
                  Mapped · {createSite.lat.toFixed(4)},{" "}
                  {createSite.lng.toFixed(4)}
                </p>
              ) : null}
              <div className="site-access-toggles">
                <div className="toggle-row site-toggle">
                  <div>
                    <p className="toggle-label">Locked gate</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={createSite.lockedGate}
                    className={`toggle${createSite.lockedGate ? " is-on" : ""}`}
                    onClick={() =>
                      patchCreateSite({ lockedGate: !createSite.lockedGate })
                    }
                  >
                    <span className="toggle-knob">
                      {createSite.lockedGate ? "✓" : "✕"}
                    </span>
                  </button>
                </div>
                <div className="toggle-row site-toggle">
                  <div>
                    <p className="toggle-label">Dog on site</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={createSite.dogOnSite}
                    className={`toggle${createSite.dogOnSite ? " is-on" : ""}`}
                    onClick={() =>
                      patchCreateSite({ dogOnSite: !createSite.dogOnSite })
                    }
                  >
                    <span className="toggle-knob">
                      {createSite.dogOnSite ? "✓" : "✕"}
                    </span>
                  </button>
                </div>
              </div>
              <label className="field">
                <span className="field-label">Access &amp; hazards</span>
                <textarea
                  className="field-control field-textarea"
                  rows={2}
                  value={createSite.accessNotes}
                  placeholder="Gate codes, dock hours, pets, PPE…"
                  onChange={(event) =>
                    patchCreateSite({ accessNotes: event.target.value })
                  }
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="panel settings-panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2>
                Sites <span className="count-pill">{draft.sites.length}</span>
              </h2>
              <p>Add, edit, reorder, or set primary / billing.</p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreateSite}
            >
              + Add site
            </button>
          </div>
          {draft.sites.length === 0 ? (
            <p className="body-copy">No sites yet.</p>
          ) : (
            <div className="stack-list site-stack">
              {draft.sites.map((item, index) => (
                <div key={item.id} className="stack-item site-card">
                  <div className="site-card-main">
                    <div className="site-card-title-row">
                      <p className="link-title">{siteTitle(item)}</p>
                      <div className="site-badge-row">
                        {item.isPrimary ? (
                          <span className="badge">Primary</span>
                        ) : null}
                        {item.isBilling ? (
                          <span className="badge badge-billing">Billing</span>
                        ) : null}
                        <span className="badge badge-kind">
                          {siteKindLabel(item.kind)}
                        </span>
                      </div>
                    </div>
                    <p className="link-sub">{siteAddress(item)}</p>
                    <p className="link-sub">
                      {siteAccessSummary(item) || "No access flags"}
                    </p>
                  </div>
                  <div className="site-card-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      disabled={index === 0}
                      onClick={() => moveSite(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      disabled={index === draft.sites.length - 1}
                      onClick={() => moveSite(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-compact"
                      onClick={() => openEditSite(item.id)}
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {mode === "create" ? (
        <section className="panel settings-panel">
          <label className="field">
            <span className="field-label">Note about this customer</span>
            <textarea
              className="field-control field-textarea"
              rows={3}
              value={customerNote}
              onChange={(event) => setCustomerNote(event.target.value)}
              placeholder="Anything worth remembering"
            />
          </label>
        </section>
      ) : null}

      <div className="hero-actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() =>
            router.push(mode === "edit" ? `/customers/${draft.id}` : "/customers")
          }
        >
          Cancel
        </button>
        {mode === "create" ? (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={isPending}
            onClick={(event) => onSubmit(event as unknown as FormEvent, true)}
          >
            Save and create another
          </button>
        ) : null}
        <button type="submit" className="btn btn-primary" disabled={isPending}>
          {isPending
            ? "Saving…"
            : mode === "create"
              ? "Save customer"
              : "Save changes"}
        </button>
      </div>

      {mode === "edit" ? (
        <SiteEditorDialog
          open={editorOpen}
          mode={editingSite ? "edit" : "create"}
          initial={editingSite}
          createDefaults={{
            isPrimary: draft.sites.length === 0,
            isBilling: draft.sites.length === 0,
            kind:
              draft.customerType === "commercial" ? "commercial" : "residence",
          }}
          onClose={() => {
            setEditorOpen(false);
            setEditingSiteId(null);
          }}
          onSave={handleSaveSite}
          onDelete={editingSite ? handleDeleteSite : undefined}
        />
      ) : null}
    </form>
  );
}
