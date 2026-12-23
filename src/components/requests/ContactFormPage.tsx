"use client";

import { useEffect, useState } from "react";
const REQUEST_AVAILABILITY = ["Any time", "Morning", "Afternoon", "Evening"];

export function ContactFormPage({ slug }: { slug: string }) {
  const [status, setStatus] = useState<
    "loading" | "ready" | "missing" | "unavailable" | "sent"
  >("loading");
  const [businessName, setBusinessName] = useState("Request service");
  const [buttonColor, setButtonColor] = useState("#18181B");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [details, setDetails] = useState("");
  const [availability, setAvailability] = useState("Any time");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/f/${encodeURIComponent(slug)}`)
      .then(async (response) => {
        const body = (await response.json()) as {
          ok?: boolean;
          businessName?: string;
          buttonColor?: string;
        };
        if (cancelled) return;
        if (response.status === 503) {
          setStatus("unavailable");
          return;
        }
        if (!response.ok || !body.ok) {
          setStatus("missing");
          return;
        }
        setBusinessName(body.businessName || "Request service");
        if (body.buttonColor) setButtonColor(body.buttonColor);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/f/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          company,
          phone,
          email,
          address,
          details,
          availability,
          title: details.slice(0, 80),
        }),
      });
      const body = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !body.ok) {
        setError(body.error || "Could not send the request.");
        setSaving(false);
        return;
      }
      setStatus("sent");
    } catch {
      setError("Could not send the request.");
      setSaving(false);
    }
  }

  if (status === "loading") {
    return (
      <main className="contact-form-page">
        <p>Loading…</p>
      </main>
    );
  }
  if (status === "unavailable") {
    return (
      <main className="contact-form-page">
        <h1>Form unavailable</h1>
        <p>This request form cannot be loaded right now.</p>
      </main>
    );
  }
  if (status === "missing") {
    return (
      <main className="contact-form-page">
        <h1>Form not available</h1>
        <p>This request form is turned off.</p>
      </main>
    );
  }
  if (status === "sent") {
    return (
      <main className="contact-form-page">
        <h1>Request sent</h1>
        <p>Thanks. {businessName} has your request.</p>
      </main>
    );
  }

  return (
    <main className="contact-form-page">
      <h1>{businessName}</h1>
      <p>Request service</p>
      <form onSubmit={submit}>
        <label className="field">
          <span className="field-label">Name</span>
          <input className="field-control" value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">Company</span>
          <input className="field-control" value={company} onChange={(event) => setCompany(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Phone</span>
          <input className="field-control" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Email</span>
          <input
            className="field-control"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Property address</span>
          <input className="field-control" value={address} onChange={(event) => setAddress(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">What do you need?</span>
          <textarea
            className="field-control"
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            required
          />
        </label>
        <label className="field">
          <span className="field-label">Availability</span>
          <select
            className="field-control"
            value={availability}
            onChange={(event) => setAvailability(event.target.value)}
          >
            {REQUEST_AVAILABILITY.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={saving}
          style={{ background: buttonColor, borderColor: buttonColor }}
        >
          {saving ? "Sending…" : "Send request"}
        </button>
      </form>
    </main>
  );
}
