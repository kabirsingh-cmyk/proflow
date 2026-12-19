"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { PhotoLinkPublicView } from "@/lib/assessment-photo-link";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; request: PhotoLinkPublicView }
  | { status: "unavailable"; message: string }
  | { status: "error"; message: string };

function askedLabel(askedAt: string | null): string | null {
  if (!askedAt) return null;
  const asked = new Date(askedAt);
  if (Number.isNaN(asked.getTime())) return null;
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round(
    (startOfDay(new Date()) - startOfDay(asked)) / 86_400_000,
  );
  if (days <= 0) return "Asked today";
  if (days === 1) return "Asked yesterday";
  return `Asked ${days} days ago`;
}

export function CustomerUploadClient() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const token = searchParams.get("t")?.trim() || "";
  const assessmentId = params.id;
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);

    async function load() {
      if (!assessmentId || !token) {
        setState({
          status: "unavailable",
          message: "This photo link is invalid or no longer accepting photos.",
        });
        return;
      }
      try {
        const response = await fetch(
          `/api/assessments/${encodeURIComponent(assessmentId)}/photo-link?t=${encodeURIComponent(token)}`,
          { signal: controller.signal, cache: "no-store" },
        );
        const body = (await response.json()) as {
          ok?: boolean;
          request?: PhotoLinkPublicView;
          error?: string;
          reason?: string;
        };
        if (cancelled) return;
        if (response.ok && body.ok && body.request) {
          setState({ status: "ready", request: body.request });
          setNote(body.request.reply || "");
          return;
        }
        if (response.status === 404 || body.reason === "unavailable") {
          setState({
            status: "unavailable",
            message:
              body.error ||
              "This photo link is invalid or no longer accepting photos.",
          });
          return;
        }
        setState({
          status: "error",
          message: body.error || "This photo link cannot be opened right now.",
        });
      } catch {
        if (cancelled) return;
        setState({
          status: "error",
          message: "This photo link cannot be opened right now.",
        });
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [assessmentId, token]);

  const previews = useMemo(
    () =>
      files.map((file) => ({
        file,
        url: URL.createObjectURL(file),
      })),
    [files],
  );

  useEffect(() => {
    return () => {
      previews.forEach((preview) => URL.revokeObjectURL(preview.url));
    };
  }, [previews]);

  async function submit() {
    if (state.status !== "ready" || sending) return;
    if (files.length === 0 && !note.trim()) {
      setSubmitError("Add a photo or a note first.");
      return;
    }
    setSending(true);
    setSubmitError(null);
    try {
      const form = new FormData();
      form.set("t", token);
      form.set("note", note.trim());
      files.forEach((file) => form.append("photos", file));
      const response = await fetch(
        `/api/assessments/${encodeURIComponent(assessmentId)}/photo-link`,
        { method: "POST", body: form },
      );
      const body = (await response.json()) as {
        ok?: boolean;
        request?: PhotoLinkPublicView;
        error?: string;
      };
      if (!response.ok || !body.ok || !body.request) {
        setSubmitError(body.error || "A photo didn't upload. Try again.");
        return;
      }
      setState({ status: "ready", request: body.request });
      setFiles([]);
      setNote(body.request.reply || "");
      setSent(true);
    } catch {
      setSubmitError("A photo didn't upload. Try again.");
    } finally {
      setSending(false);
    }
  }

  const asked =
    state.status === "ready" ? askedLabel(state.request.askedAt) : null;

  return (
    <div className="customer-upload-page">
      <div className="customer-upload-card">
        <p className="section-kicker">
          {state.status === "ready" ? state.request.businessName : "Jobsflow"}
        </p>
        {state.status === "loading" ? (
          <h1>Loading photos…</h1>
        ) : null}
        {state.status === "unavailable" ? (
          <>
            <h1>Link unavailable</h1>
            <p>{state.message}</p>
          </>
        ) : null}
        {state.status === "error" ? (
          <>
            <h1>Couldn’t open this link</h1>
            <p>{state.message}</p>
          </>
        ) : null}
        {state.status === "ready" ? (
          <>
            <h1>Photos for your visit</h1>
            {state.request.siteAddress ? (
              <p className="upload-for">{state.request.siteAddress}</p>
            ) : null}
            {asked ? <p className="upload-for">{asked}</p> : null}
            <p className="upload-question">{state.request.photoQuestion}</p>
            {sent ? (
              <p className="upload-for">
                Sent to {state.request.businessName}. You can add more below if
                you forgot something.
              </p>
            ) : null}
            {state.request.photos.length > 0 ? (
              <ul className="customer-upload-thumbs">
                {state.request.photos.map((photo) => (
                  <li key={photo.id}>
                    {photo.url ? (
                      // Customer reply photos are short-lived signed URLs.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo.url} alt={photo.label} />
                    ) : (
                      <span>{photo.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            <label className="upload-picker">
              <span>Tap to add photo</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
                multiple
                onChange={(event) => {
                  const picked = Array.from(event.target.files || []);
                  setFiles((current) => [...current, ...picked].slice(0, 10));
                  event.target.value = "";
                }}
              />
            </label>
            {previews.length > 0 ? (
              <ul className="customer-upload-thumbs">
                {previews.map((preview) => (
                  <li key={`${preview.file.name}-${preview.file.size}-${preview.url}`}>
                    {/* Local preview before submit. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview.url} alt={preview.file.name} />
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() =>
                        setFiles((current) =>
                          current.filter((file) => file !== preview.file),
                        )
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <label className="field">
              <span className="field-label">Anything they should know</span>
              <textarea
                className="field-control field-textarea"
                rows={3}
                maxLength={2000}
                value={note}
                placeholder="Optional details"
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            {submitError ? <p className="upload-error">{submitError}</p> : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={sending}
              onClick={() => void submit()}
            >
              {sending ? "Sending…" : "Submit"}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
