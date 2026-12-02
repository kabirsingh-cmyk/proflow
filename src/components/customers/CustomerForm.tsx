"use client";

import { FormEvent, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TagsEditor } from "@/components/customers/TagsEditor";
import {
  emptyCustomer,
  emptySite,
  formatPhone,
  mergeSuggestedTags,
  suggestedTagsFor,
  upsertCustomer,
  type ContactPreference,
  type Customer,
  type CustomerType,
  type DeliveryPreference,
} from "@/lib/customers";
import {
  getServerSettingsSnapshot,
  getSettingsSnapshot,
  subscribeSettings,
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
  const industries = settings.industries;

  const [draft, setDraft] = useState<Customer>(
    initial ?? {
      ...emptyCustomer(industries),
      sites: [emptySite(true)],
    },
  );
  const [includeSite, setIncludeSite] = useState((initial?.sites.length ?? 1) > 0);
  const [customerNote, setCustomerNote] = useState("");
  const [siteNote, setSiteNote] = useState(initial?.sites[0]?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const site = draft.sites[0] ?? emptySite(true);
  const suggestions = useMemo(
    () => suggestedTagsFor(draft.customerType, industries),
    [draft.customerType, industries],
  );

  function patchSite(patch: Partial<typeof site>) {
    setDraft((current) => ({
      ...current,
      sites: [{ ...site, ...patch }],
    }));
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

    startTransition(() => {
      const now = new Date().toISOString();
      const next: Customer = {
        ...draft,
        companyName: draft.companyName.trim(),
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        phone: formatPhone(draft.phone),
        email: draft.email.trim(),
        tags: draft.tags,
        updatedAt: now,
        createdAt: mode === "create" ? now : draft.createdAt,
        sites: includeSite
          ? [
              {
                ...site,
                note: siteNote.trim(),
                name: site.name.trim(),
                line1: site.line1.trim(),
                line2: site.line2.trim(),
                city: site.city.trim(),
                state: site.state.trim(),
                zip: site.zip.trim(),
                accessNotes: site.accessNotes.trim(),
              },
            ]
          : mode === "edit"
            ? draft.sites
            : [],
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
        setDraft({ ...emptyCustomer(industries), sites: [emptySite(true)] });
        setCustomerNote("");
        setSiteNote("");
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
                Job location — home, facility, campus, or jobsite.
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
            <div className="fields fields-tight">
              <label className="field">
                <span className="field-label">Site name</span>
                <input
                  className="field-control"
                  value={site.name}
                  placeholder="HQ · Building A · Home"
                  onChange={(event) => patchSite({ name: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Address line 1</span>
                <input
                  className="field-control"
                  value={site.line1}
                  onChange={(event) => patchSite({ line1: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Address line 2</span>
                <input
                  className="field-control"
                  value={site.line2}
                  onChange={(event) => patchSite({ line2: event.target.value })}
                />
              </label>
              <div className="field-grid-2">
                <label className="field">
                  <span className="field-label">City</span>
                  <input
                    className="field-control"
                    value={site.city}
                    onChange={(event) => patchSite({ city: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="field-label">State</span>
                  <input
                    className="field-control"
                    value={site.state}
                    onChange={(event) => patchSite({ state: event.target.value })}
                  />
                </label>
              </div>
              <label className="field">
                <span className="field-label">ZIP</span>
                <input
                  className="field-control"
                  value={site.zip}
                  onChange={(event) => patchSite({ zip: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Access &amp; hazards</span>
                <textarea
                  className="field-control field-textarea"
                  rows={3}
                  value={site.accessNotes}
                  placeholder="Gate codes, dock hours, pets, PPE, who to check in with…"
                  onChange={(event) =>
                    patchSite({ accessNotes: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span className="field-label">Note about this site</span>
                <textarea
                  className="field-control field-textarea"
                  rows={3}
                  value={siteNote}
                  onChange={(event) => setSiteNote(event.target.value)}
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="panel settings-panel">
          <div className="panel-head panel-head-spread">
            <div>
              <h2>Sites</h2>
              <p>Edit existing job locations or add another.</p>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() =>
                setDraft((current) => ({
                  ...current,
                  sites: [...current.sites, emptySite(current.sites.length === 0)],
                }))
              }
            >
              + Add site
            </button>
          </div>
          {draft.sites.length === 0 ? (
            <p className="body-copy">No sites yet.</p>
          ) : (
            <div className="stack-list">
              {draft.sites.map((item, index) => (
                <div key={item.id} className="stack-item property-card">
                  <div className="fields fields-tight" style={{ width: "100%" }}>
                    <label className="field">
                      <span className="field-label">Site name</span>
                      <input
                        className="field-control"
                        value={item.name}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            sites: current.sites.map((siteItem, siteIndex) =>
                              siteIndex === index
                                ? { ...siteItem, name: event.target.value }
                                : siteItem,
                            ),
                          }))
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Address line 1</span>
                      <input
                        className="field-control"
                        value={item.line1}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            sites: current.sites.map((siteItem, siteIndex) =>
                              siteIndex === index
                                ? { ...siteItem, line1: event.target.value }
                                : siteItem,
                            ),
                          }))
                        }
                      />
                    </label>
                    <div className="field-grid-2">
                      <label className="field">
                        <span className="field-label">City</span>
                        <input
                          className="field-control"
                          value={item.city}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              sites: current.sites.map((siteItem, siteIndex) =>
                                siteIndex === index
                                  ? { ...siteItem, city: event.target.value }
                                  : siteItem,
                              ),
                            }))
                          }
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">State / ZIP</span>
                        <div className="field-grid-2">
                          <input
                            className="field-control"
                            value={item.state}
                            placeholder="CA"
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                sites: current.sites.map((siteItem, siteIndex) =>
                                  siteIndex === index
                                    ? { ...siteItem, state: event.target.value }
                                    : siteItem,
                                ),
                              }))
                            }
                          />
                          <input
                            className="field-control"
                            value={item.zip}
                            placeholder="94103"
                            onChange={(event) =>
                              setDraft((current) => ({
                                ...current,
                                sites: current.sites.map((siteItem, siteIndex) =>
                                  siteIndex === index
                                    ? { ...siteItem, zip: event.target.value }
                                    : siteItem,
                                ),
                              }))
                            }
                          />
                        </div>
                      </label>
                    </div>
                    <label className="field">
                      <span className="field-label">Access &amp; hazards</span>
                      <textarea
                        className="field-control field-textarea"
                        rows={2}
                        value={item.accessNotes}
                        onChange={(event) =>
                          setDraft((current) => ({
                            ...current,
                            sites: current.sites.map((siteItem, siteIndex) =>
                              siteIndex === index
                                ? {
                                    ...siteItem,
                                    accessNotes: event.target.value,
                                  }
                                : siteItem,
                            ),
                          }))
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          sites: current.sites.filter((_, siteIndex) => siteIndex !== index),
                        }))
                      }
                    >
                      Remove site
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
    </form>
  );
}
