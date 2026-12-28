"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { isDialogEscapeKey } from "@/lib/dialog-escape";

/** Shared dialog used by Timesheets and Expenses. Escape closes it, and focus returns. */
export function AppDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const sheet = sheetRef.current;
    const focusable =
      sheet?.querySelector<HTMLElement>("input, select, textarea") ||
      sheet?.querySelector<HTMLElement>("button");
    focusable?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!isDialogEscapeKey(event)) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnFocus.current?.focus();
    };
  }, []);

  return (
    <div
      className="modal-backdrop timesheets-dialog-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className="modal-sheet timesheets-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={titleId} className="panel-title">
            {title}
          </h2>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
