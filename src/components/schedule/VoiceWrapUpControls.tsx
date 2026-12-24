"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { VOICE_WRAPUP_MAX_AUDIO_SECONDS } from "@/lib/ai/voice-wrapup-constants";
import type { VisitCharge } from "@/lib/schedule";
import { createEntityId } from "@/lib/ids";
import { parseMoneyInput } from "@/lib/invoices";
import { recordAiOutcome } from "@/lib/ai/outcome-client";
import { formatMoney } from "@/lib/schedule";

export type VoiceWrapUpApply = {
  visitNotes: string;
  customerReportNotes: string;
  charges: VisitCharge[];
  unmatched: Array<{ label: string; note: string }>;
  transcript: string;
  aiRunId: string | null;
};

type Props = {
  jobId: string;
  jobTitle?: string;
  jobService?: string;
  billingType?: string;
  existingVisitNotes?: string;
  existingCustomerReportNotes?: string;
  /** Price-book items already billed on this job (quote lines + charges). */
  existingBookItemIds?: string[];
  disabled?: boolean;
  onFlash: (message: string) => void;
  onApply: (draft: VoiceWrapUpApply) => void;
};

type DraftPreview = VoiceWrapUpApply;

export function VoiceWrapUpControls({
  jobId,
  jobTitle,
  jobService,
  billingType,
  existingVisitNotes,
  existingCustomerReportNotes,
  existingBookItemIds,
  disabled,
  onFlash,
  onApply,
}: Props) {
  const canSeePrices = useCan("nav.priceBook");
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );

  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [preview, setPreview] = useState<DraftPreview | null>(null);
  /** Office/tech price for each not-in-book item, by index into unmatched. */
  const [unmatchedPrices, setUnmatchedPrices] = useState<Record<number, string>>(
    {},
  );
  /** Charge ids to apply. Items already on the job start unticked. */
  const [includedChargeIds, setIncludedChargeIds] = useState<Set<string>>(
    new Set(),
  );
  const alreadyOnJob = new Set(existingBookItemIds ?? []);
  const isDuplicate = (charge: VisitCharge) =>
    Boolean(charge.priceBookItemId && alreadyOnJob.has(charge.priceBookItemId));
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const tickRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (tickRef.current) window.clearInterval(tickRef.current);
      const rec = mediaRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  function stopTicker() {
    if (tickRef.current) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }

  async function startRecording() {
    if (disabled || pending || recording) return;
    if (!workspace.orgId) {
      onFlash("Sign in to a workspace to use voice wrap-up");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onFlash("This browser can’t record audio — paste a transcript instead");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        stopTicker();
        setRecording(false);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const seconds = Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000),
        );
        void runWrapup({ audio: blob, audioSeconds: seconds });
      };
      mediaRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);
      setPreview(null);
      recorder.start(250);
      tickRef.current = window.setInterval(() => {
        const sec = Math.round((Date.now() - startedAtRef.current) / 1000);
        setElapsedSec(sec);
        if (sec >= VOICE_WRAPUP_MAX_AUDIO_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch {
      onFlash("Microphone permission denied");
    }
  }

  function stopRecording() {
    const rec = mediaRef.current;
    if (!rec || rec.state === "inactive") return;
    try {
      rec.stop();
    } catch {
      setRecording(false);
      stopTicker();
    }
  }

  async function runWrapup(opts: {
    audio?: Blob | null;
    audioSeconds?: number | null;
    pastedTranscript?: string;
  }) {
    if (!workspace.orgId) {
      onFlash("Sign in to a workspace to use voice wrap-up");
      return;
    }
    setPending(true);
    setPreview(null);
    try {
      let res: Response;
      if (opts.audio) {
        const form = new FormData();
        form.append("organizationId", workspace.orgId);
        form.append("jobId", jobId);
        form.append(
          "audioSeconds",
          String(opts.audioSeconds ?? 0),
        );
        // Price book loaded server-side from price_book_items.
        form.append(
          "jobContext",
          JSON.stringify({
            title: jobTitle || "",
            service: jobService || "",
            billingType: billingType || "",
            existingVisitNotes: existingVisitNotes || "",
            existingCustomerReportNotes: existingCustomerReportNotes || "",
          }),
        );
        if (opts.pastedTranscript?.trim()) {
          form.append("transcript", opts.pastedTranscript.trim());
        }
        form.append(
          "audio",
          opts.audio,
          opts.audio.type.includes("mp4") ? "wrapup.m4a" : "wrapup.webm",
        );
        res = await fetch("/api/ai/voice-wrapup", {
          method: "POST",
          body: form,
        });
      } else {
        res = await fetch("/api/ai/voice-wrapup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: workspace.orgId,
            jobId,
            transcript: opts.pastedTranscript || transcript,
            jobContext: {
              title: jobTitle || "",
              service: jobService || "",
              billingType: billingType || "",
              existingVisitNotes: existingVisitNotes || "",
              existingCustomerReportNotes: existingCustomerReportNotes || "",
            },
          }),
        });
      }
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        visitNotes?: string;
        customerReportNotes?: string;
        charges?: VisitCharge[];
        unmatched?: Array<{ label: string; note: string }>;
        transcript?: string;
        aiRunId?: string | null;
      } | null;
      if (!res.ok || !json?.ok) {
        onFlash(json?.error || "Could not draft wrap-up");
        return;
      }
      const next: DraftPreview = {
        visitNotes: json.visitNotes || "",
        customerReportNotes: json.customerReportNotes || "",
        charges: Array.isArray(json.charges) ? json.charges : [],
        unmatched: Array.isArray(json.unmatched) ? json.unmatched : [],
        transcript: json.transcript || "",
        aiRunId: json.aiRunId ?? null,
      };
      if (next.transcript) setTranscript(next.transcript);
      setUnmatchedPrices({});
      setIncludedChargeIds(
        new Set(next.charges.filter((c) => !isDuplicate(c)).map((c) => c.id)),
      );
      setPreview(next);
      onFlash(
        next.charges.length
          ? `Drafted ${next.charges.length} charge${next.charges.length === 1 ? "" : "s"}`
          : "Wrap-up drafted — review notes",
      );
    } catch {
      onFlash("Could not draft wrap-up");
    } finally {
      setPending(false);
    }
  }

  function applyPreview() {
    if (!preview) return;
    // Items the book can't price never vanish: priced here → custom charge,
    // left blank → "Not billed" line in private notes for the office.
    const custom: VisitCharge[] = [];
    const unbilled: string[] = [];
    preview.unmatched.forEach((item, index) => {
      const cents = parseMoneyInput(unmatchedPrices[index] ?? "");
      if (cents > 0) {
        custom.push({
          id: createEntityId("chg"),
          label: item.label,
          amountCents: cents,
          kind: "charge",
          priceBookItemId: null,
        });
      } else {
        unbilled.push(item.label);
      }
    });
    const kept = preview.charges.filter((c) => includedChargeIds.has(c.id));
    const skipped = preview.charges.filter((c) => !includedChargeIds.has(c.id));
    // Office changed the default (ticked a duplicate or unticked a new one).
    const overrode = preview.charges.some(
      (c) => includedChargeIds.has(c.id) === isDuplicate(c),
    );
    const baseNotes = preview.visitNotes || existingVisitNotes || "";
    const visitNotes = unbilled.length
      ? [baseNotes, `Not billed (not in price book): ${unbilled.join(", ")}`]
          .filter(Boolean)
          .join("\n")
      : preview.visitNotes;
    onApply({
      ...preview,
      visitNotes,
      charges: [...kept, ...custom],
    });
    recordAiOutcome({
      aiRunId: preview.aiRunId,
      // Edits here: pricing not-in-book items, or ticking charges on/off.
      outcome: custom.length || overrode ? "edited" : "accepted",
      reasonCode: "voice_wrapup_apply",
      original: {
        charges: preview.charges.map((c) => ({ label: c.label, amountCents: c.amountCents })),
        unmatched: preview.unmatched.map((u) => u.label),
      },
      final: {
        skippedAlreadyOnJob: skipped.map((c) => c.label),
        charges: [...kept, ...custom].map((c) => ({
          label: c.label,
          amountCents: c.amountCents,
          fromBook: Boolean(c.priceBookItemId),
        })),
        notBilled: unbilled,
      },
    });
    setPreview(null);
    const notes = [
      skipped.length ? `skipped (already on job): ${skipped.length}` : "",
      unbilled.length
        ? `not billed: ${unbilled.join(", ")} (noted in private notes)`
        : "",
    ].filter(Boolean);
    onFlash(
      notes.length
        ? `Applied · ${notes.join(" · ")}`
        : "Applied wrap-up to this visit",
    );
  }

  const busy = disabled || pending || recording;

  return (
    <div className="voice-wrapup">
      <div className="voice-wrapup-actions">
        {recording ? (
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            onClick={stopRecording}
          >
            Stop · {elapsedSec}s
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-tiny"
            disabled={busy}
            onClick={() => void startRecording()}
          >
            {pending ? "Drafting…" : "Record wrap-up"}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          Upload audio
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.webm,.m4a,.mp3,.wav"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void runWrapup({ audio: file, audioSeconds: null });
          }}
        />
        <button
          type="button"
          className="btn btn-ghost btn-tiny"
          disabled={busy || !transcript.trim()}
          onClick={() =>
            void runWrapup({ pastedTranscript: transcript.trim() })
          }
        >
          Draft from text
        </button>
      </div>
      <label className="field" style={{ marginTop: "0.5rem" }}>
        <span className="field-label">Transcript (optional paste)</span>
        <textarea
          className="field-control"
          rows={2}
          value={transcript}
          disabled={pending || recording}
          onChange={(event) => setTranscript(event.target.value)}
          placeholder="Or paste what you said on site…"
        />
        <span className="field-hint">
          Up to {VOICE_WRAPUP_MAX_AUDIO_SECONDS / 60} min audio. Charges only
          from your price book.
        </span>
      </label>

      {preview ? (
        <div className="voice-wrapup-preview">
          <p className="section-kicker">AI draft — confirm to apply</p>
          {preview.visitNotes ? (
            <p className="field-hint">
              <strong>Private:</strong> {preview.visitNotes}
            </p>
          ) : null}
          {preview.customerReportNotes ? (
            <p className="field-hint">
              <strong>Customer:</strong> {preview.customerReportNotes}
            </p>
          ) : null}
          {preview.charges.length ? (
            <ul className="visit-charge-list">
              {preview.charges.map((charge) => (
                <li key={charge.id}>
                  <label style={{ display: "flex", gap: "0.4rem", alignItems: "baseline" }}>
                    <input
                      type="checkbox"
                      checked={includedChargeIds.has(charge.id)}
                      onChange={(event) => {
                        const on = event.target.checked;
                        setIncludedChargeIds((prev) => {
                          const nextSet = new Set(prev);
                          if (on) nextSet.add(charge.id);
                          else nextSet.delete(charge.id);
                          return nextSet;
                        });
                      }}
                    />
                    <span>
                      {charge.label}
                      {isDuplicate(charge) ? (
                        <em className="field-hint">
                          {" "}
                          · Already on this job — tick to bill it again
                        </em>
                      ) : null}
                    </span>
                  </label>
                  {canSeePrices ? (
                    <strong>{formatMoney(charge.amountCents)}</strong>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">No book-priced charges in this draft.</p>
          )}
          {preview.unmatched.length ? (
            <div className="voice-wrapup-unmatched">
              <p className="field-hint">
                {canSeePrices
                  ? "Not in your price book — add a price to bill it, or leave blank and it’s noted as not billed:"
                  : `Not in the price book — noted for the office: ${preview.unmatched
                      .map((item) => item.label)
                      .join(", ")}`}
              </p>
              {!canSeePrices ? null : preview.unmatched.map((item, index) => (
                <label
                  key={`${item.label}-${index}`}
                  className="field"
                  style={{ marginTop: "0.25rem" }}
                >
                  <span className="field-label">{item.label} ($)</span>
                  <input
                    className="field-control"
                    inputMode="decimal"
                    placeholder="Not billed"
                    value={unmatchedPrices[index] ?? ""}
                    onChange={(event) =>
                      setUnmatchedPrices((prev) => ({
                        ...prev,
                        [index]: event.target.value,
                      }))
                    }
                  />
                </label>
              ))}
            </div>
          ) : null}
          <div className="voice-wrapup-actions" style={{ marginTop: "0.5rem" }}>
            <button
              type="button"
              className="btn btn-primary btn-tiny"
              onClick={applyPreview}
            >
              Apply to visit
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-tiny"
              onClick={() => {
                recordAiOutcome({
                  aiRunId: preview.aiRunId,
                  outcome: "discarded",
                  reasonCode: "voice_wrapup_discard",
                });
                setPreview(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
