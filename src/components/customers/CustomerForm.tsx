"use client";

import { FormEvent, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  emptyCustomer,
  emptyProperty,
  formatPhone,
  upsertCustomer,
  type ContactPreference,
  type Customer,
  type DeliveryPreference,
  type LawnSize,
} from "@/lib/customers";

export function CustomerForm({
  initial,
  mode,
}: {
  initial?: Customer;
  mode: "create" | "edit";
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Customer>(
    initial ?? {
      ...emptyCustomer(),
      properties: [emptyProperty(true)],
    },
  );
  const [includeProperty, setIncludeProperty] = useState(
    (initial?.properties.length ?? 1) > 0,
  );
  const [customerNote, setCustomerNote] = useState("");
  const [propertyNote, setPropertyNote] = useState(
    initial?.properties[0]?.note ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const property = draft.properties[0] ?? emptyProperty(true);

  function patchProperty(patch: Partial<typeof property>) {
    setDraft((current) => ({
      ...current,
      properties: [{ ...property, ...patch }],
    }));
  }

  function onSubmit(event: FormEvent, createAnother: boolean) {
    event.preventDefault();
    if (!draft.firstName.trim() && !draft.lastName.trim()) {
      setError("Enter at least a first or last name.");
      return;
    }

    startTransition(() => {
      const now = new Date().toISOString();
      const next: Customer = {
        ...draft,
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        phone: formatPhone(draft.phone),
        email: draft.email.trim(),
        updatedAt: now,
        createdAt: mode === "create" ? now : draft.createdAt,
        properties: includeProperty
          ? [
              {
                ...property,
                note: propertyNote.trim(),
                line1: property.line1.trim(),
                line2: property.line2.trim(),
                city: property.city.trim(),
                state: property.state.trim(),
                zip: property.zip.trim(),
              },
            ]
          : mode === "edit"
            ? draft.properties
            : [],
        notes:
          mode === "create" && customerNote.trim()
            ? [
                {
                  id: `note-${Math.random().toString(36).slice(2, 8)}`,
                  body: customerNote.trim(),
                  createdAt: now,
                  scope: "customer",
                  propertyId: null,
                },
              ]
            : draft.notes,
      };

      upsertCustomer(next);
      if (createAnother) {
        setDraft({ ...emptyCustomer(), properties: [emptyProperty(true)] });
        setCustomerNote("");
        setPropertyNote("");
        setIncludeProperty(true);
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
            <p>Name required · phone and email optional.</p>
          </div>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="field-grid-2">
          <label className="field">
            <span className="field-label">First name</span>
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
            <span className="field-label">Last name</span>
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
      </section>

      {mode === "create" ? (
        <section className="panel settings-panel">
          <div className="toggle-row" style={{ borderTop: "none", paddingTop: 0 }}>
            <div>
              <p className="toggle-label">Also create a property</p>
              <p className="toggle-desc">
                Most customers need an address so you can schedule work.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeProperty}
              className={`toggle${includeProperty ? " is-on" : ""}`}
              onClick={() => setIncludeProperty((value) => !value)}
            >
              <span className="toggle-knob">{includeProperty ? "✓" : "✕"}</span>
            </button>
          </div>

          {includeProperty ? (
            <div className="fields fields-tight">
              <label className="field">
                <span className="field-label">Address line 1</span>
                <input
                  className="field-control"
                  value={property.line1}
                  onChange={(event) => patchProperty({ line1: event.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Address line 2</span>
                <input
                  className="field-control"
                  value={property.line2}
                  onChange={(event) => patchProperty({ line2: event.target.value })}
                />
              </label>
              <div className="field-grid-2">
                <label className="field">
                  <span className="field-label">City</span>
                  <input
                    className="field-control"
                    value={property.city}
                    onChange={(event) => patchProperty({ city: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="field-label">State</span>
                  <input
                    className="field-control"
                    value={property.state}
                    onChange={(event) => patchProperty({ state: event.target.value })}
                  />
                </label>
              </div>
              <div className="field-grid-2">
                <label className="field">
                  <span className="field-label">ZIP</span>
                  <input
                    className="field-control"
                    value={property.zip}
                    onChange={(event) => patchProperty({ zip: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Lawn size</span>
                  <select
                    className="field-control"
                    value={property.lawnSize ?? ""}
                    onChange={(event) =>
                      patchProperty({
                        lawnSize: (event.target.value || null) as LawnSize,
                      })
                    }
                  >
                    <option value="">Not set</option>
                    <option value="small">Small</option>
                    <option value="medium">Medium</option>
                    <option value="large">Large</option>
                  </select>
                </label>
              </div>
              <div className="toggle-row">
                <div>
                  <p className="toggle-label">Locked gate</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  className={`toggle${property.lockedGate ? " is-on" : ""}`}
                  aria-checked={property.lockedGate}
                  onClick={() =>
                    patchProperty({ lockedGate: !property.lockedGate })
                  }
                >
                  <span className="toggle-knob">
                    {property.lockedGate ? "✓" : "✕"}
                  </span>
                </button>
              </div>
              {property.lockedGate ? (
                <label className="field">
                  <span className="field-label">Gate code / access</span>
                  <input
                    className="field-control"
                    value={property.gateNotes}
                    onChange={(event) =>
                      patchProperty({ gateNotes: event.target.value })
                    }
                  />
                </label>
              ) : null}
              <div className="toggle-row">
                <div>
                  <p className="toggle-label">Dog on property</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  className={`toggle${property.dogOnProperty ? " is-on" : ""}`}
                  aria-checked={property.dogOnProperty}
                  onClick={() =>
                    patchProperty({ dogOnProperty: !property.dogOnProperty })
                  }
                >
                  <span className="toggle-knob">
                    {property.dogOnProperty ? "✓" : "✕"}
                  </span>
                </button>
              </div>
              {property.dogOnProperty ? (
                <label className="field">
                  <span className="field-label">Dog notes</span>
                  <input
                    className="field-control"
                    value={property.dogNotes}
                    onChange={(event) =>
                      patchProperty({ dogNotes: event.target.value })
                    }
                  />
                </label>
              ) : null}
              <label className="field">
                <span className="field-label">Note about this property</span>
                <textarea
                  className="field-control field-textarea"
                  rows={3}
                  value={propertyNote}
                  onChange={(event) => setPropertyNote(event.target.value)}
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : null}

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
          onClick={() => router.push(mode === "edit" ? `/customers/${draft.id}` : "/customers")}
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
          {isPending ? "Saving…" : mode === "create" ? "Save customer" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
