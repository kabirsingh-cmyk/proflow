"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useCan } from "@/components/auth/RoleGate";
import {
  activeTemplates,
  attachmentProgress,
  ensureChecklistsHydrated,
  getChecklistsSnapshot,
  getServerChecklistsSnapshot,
  isAnswerItemFilled,
  snapshotAttachment,
  subscribeChecklists,
  type JobChecklistAnswerItem,
  type JobChecklistAttachment,
} from "@/lib/checklists";
import { getJob, syncSeriesVisitChecklists, updateVisitFields } from "@/lib/schedule";
import { isFieldTech } from "@/lib/permissions";
import {
  getWorkspaceState,
  loadSeriesVisits,
  workspaceSaveFailed,
  workspaceWritesSettled,
} from "@/lib/workspace/store";

type Props = {
  jobId: string;
  attachments: JobChecklistAttachment[];
  readOnly?: boolean;
  onFlash?: (message: string) => void;
};

export function VisitChecklistsPanel({
  jobId,
  attachments,
  readOnly = false,
  onFlash,
}: Props) {
  const state = useSyncExternalStore(
    subscribeChecklists,
    getChecklistsSnapshot,
    getServerChecklistsSnapshot,
  );
  const canOpenLibrary = useCan("nav.checklists");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(
    attachments[0]?.id ?? null,
  );

  const available = useMemo(() => {
    const attachedIds = new Set(attachments.map((a) => a.templateId));
    return activeTemplates(state).filter((t) => !attachedIds.has(t.id));
  }, [state, attachments]);

  const totals = useMemo(() => {
    let done = 0;
    let total = 0;
    let requiredLeft = 0;
    for (const att of attachments) {
      const p = attachmentProgress(att);
      done += p.done;
      total += p.total;
      requiredLeft += p.requiredLeft;
    }
    return { done, total, requiredLeft };
  }, [attachments]);

  async function persist(next: JobChecklistAttachment[]) {
    const previous = attachments;
    const job = getJob(jobId);
    const role = getWorkspaceState().membershipRole;
    if (
      !isFieldTech(role) &&
      job?.seriesId &&
      JSON.stringify(previous.map((row) => row.templateId)) !==
        JSON.stringify(next.map((row) => row.templateId))
    ) {
      try {
        await loadSeriesVisits(jobId);
      } catch {
        onFlash?.(
          "Saved on this visit. Later visits in the series could not be loaded.",
        );
      }
    }
    updateVisitFields(jobId, { attachedChecklists: next });
    if (!isFieldTech(role) && job?.seriesId) {
      const laterIds = syncSeriesVisitChecklists(jobId, previous, next);
      await workspaceWritesSettled().catch(() => undefined);
      const failed = laterIds.filter((id) => workspaceSaveFailed("jobs", id));
      if (failed.length) {
        onFlash?.(
          `Saved on this visit. ${failed.length} later visit${
            failed.length === 1 ? "" : "s"
          } did not save.`,
        );
      }
    }
  }

  function attachTemplate(templateId: string) {
    const template = state.templates.find((t) => t.id === templateId);
    if (!template) return;
    const next = [...attachments, snapshotAttachment(template)];
    void persist(next);
    setExpandedId(next[next.length - 1]?.id ?? null);
    setPickerOpen(false);
    onFlash?.(`Attached “${template.name}”.`);
    void ensureChecklistsHydrated();
  }

  function detach(attachmentId: string) {
    if (!window.confirm("Remove this checklist from the visit?")) return;
    void persist(attachments.filter((a) => a.id !== attachmentId));
    onFlash?.("Checklist removed from visit.");
  }

  function patchItem(
    attachmentId: string,
    itemId: string,
    patch: Partial<JobChecklistAnswerItem>,
  ) {
    persist(
      attachments.map((att) =>
        att.id !== attachmentId
          ? att
          : {
              ...att,
              items: att.items.map((item) =>
                item.id === itemId ? { ...item, ...patch } : item,
              ),
            },
      ),
    );
  }

  return (
    <section className="panel settings-panel visit-dense-panel visit-checklists-panel">
      <header className="panel-head panel-head-spread">
        <div>
          <h2 className="panel-title">
            {attachments.length === 0
              ? "None attached"
              : `${totals.done} of ${totals.total} answered`}
          </h2>
          {totals.requiredLeft > 0 ? (
            <p className="field-hint visit-checklist-block-hint">
              {totals.requiredLeft} required left — fill before Complete
            </p>
          ) : null}
        </div>
        {!readOnly ? (
          <div className="panel-actions">
            <button
              type="button"
              className="text-link"
              onClick={() => {
                void ensureChecklistsHydrated();
                setPickerOpen(true);
              }}
            >
              + Attach template
            </button>
            {canOpenLibrary ? (
              <Link href="/checklists" className="text-link">
                Library
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>

      {attachments.length === 0 ? (
        <p className="field-hint">
          Attach a named template from the library — checkbox, number, or short
          text. Shops build any trade.
        </p>
      ) : (
        <ul className="visit-template-list">
          {attachments.map((att) => {
            const progress = attachmentProgress(att);
            const open = expandedId === att.id;
            return (
              <li key={att.id} className="visit-template-card">
                <button
                  type="button"
                  className="visit-template-toggle"
                  onClick={() => setExpandedId(open ? null : att.id)}
                  aria-expanded={open}
                >
                  <span>
                    <strong>{att.templateName}</strong>
                    <small>
                      {progress.done}/{progress.total}
                      {progress.requiredLeft
                        ? ` · ${progress.requiredLeft} required`
                        : " · ready"}
                    </small>
                  </span>
                  <span aria-hidden>{open ? "▾" : "▸"}</span>
                </button>
                {open ? (
                  <div className="visit-template-body">
                    <ul className="visit-template-items">
                      {att.items.map((item) => (
                        <li key={item.id}>
                          <AnswerField
                            item={item}
                            readOnly={readOnly}
                            onChange={(patch) =>
                              patchItem(att.id, item.id, patch)
                            }
                          />
                        </li>
                      ))}
                    </ul>
                    {!readOnly ? (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => detach(att.id)}
                      >
                        Remove from visit
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {pickerOpen ? (
        <div
          className="visit-modal-backdrop"
          role="presentation"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="visit-complete-modal panel checklist-attach-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attach-checklist-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="visit-complete-head">
              <button
                type="button"
                className="btn btn-ghost btn-tiny"
                onClick={() => setPickerOpen(false)}
              >
                ←
              </button>
              <span>Attach template</span>
            </header>
            <h2 id="attach-checklist-title" className="visit-complete-title">
              Pick a checklist
            </h2>
            <p className="field-hint">
              Any template — not locked to a trade.
              {canOpenLibrary ? (
                <>
                  {" "}
                  <Link href="/checklists/new">Create new</Link>
                </>
              ) : null}
            </p>
            {available.length === 0 ? (
              <p className="field-hint">
                Every active template is already on this visit, or the library is
                empty.
              </p>
            ) : (
              <ul className="checklist-attach-list">
                {available.map((template) => (
                  <li key={template.id}>
                    <button
                      type="button"
                      className="checklist-attach-row"
                      onClick={() => attachTemplate(template.id)}
                    >
                      <span>
                        <strong>{template.name}</strong>
                        <small>
                          {template.items.length} items
                          {template.isSeed ? " · example" : ""}
                        </small>
                      </span>
                      <span className="text-link">Attach</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function AnswerField({
  item,
  readOnly,
  onChange,
}: {
  item: JobChecklistAnswerItem;
  readOnly: boolean;
  onChange: (patch: Partial<JobChecklistAnswerItem>) => void;
}) {
  const filled = isAnswerItemFilled(item);
  const label = (
    <span className="visit-answer-label">
      {item.label}
      {item.required ? <em aria-label="required">*</em> : null}
      {!item.required && !filled ? (
        <small className="is-optional">optional</small>
      ) : null}
    </span>
  );

  if (item.type === "checkbox") {
    return (
      <label className="visit-check-row visit-answer-row">
        <input
          type="checkbox"
          checked={item.checked}
          disabled={readOnly}
          onChange={(event) => onChange({ checked: event.target.checked })}
        />
        {label}
      </label>
    );
  }

  if (item.type === "number") {
    return (
      <label className="field visit-answer-field">
        {label}
        <span className="visit-number-wrap">
          <input
            className="field-control"
            type="number"
            inputMode="decimal"
            disabled={readOnly}
            value={item.numberValue ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              onChange({
                numberValue: raw === "" ? null : Number(raw),
              });
            }}
            placeholder="0"
          />
          {item.unit ? <span className="visit-unit">{item.unit}</span> : null}
        </span>
      </label>
    );
  }

  return (
    <label className="field visit-answer-field">
      {label}
      <input
        className="field-control"
        type="text"
        disabled={readOnly}
        value={item.textValue}
        onChange={(event) => onChange({ textValue: event.target.value })}
        placeholder="Short answer"
        autoComplete="off"
      />
    </label>
  );
}
