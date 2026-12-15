"use client";

import { ChangeEvent, ReactNode } from "react";

export function SectionCard({
  id,
  title,
  description,
  children,
  actions,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section id={id} className="panel settings-panel">
      <div className="panel-head panel-head-spread">
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions ? <div className="panel-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function TextInput({
  value,
  onChange,
  type = "text",
  placeholder,
  disabled,
  required,
}: {
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <input
      className="field-control"
      type={type}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function SelectInput({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      className="field-control"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function TextArea({
  value,
  onChange,
  rows = 5,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  return (
    <textarea
      className="field-control field-textarea"
      rows={rows}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`toggle-row${disabled ? " is-disabled" : ""}`}>
      <div>
        <p className="toggle-label">{label}</p>
        {description ? <p className="toggle-desc">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`toggle${checked ? " is-on" : ""}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="toggle-knob">{checked ? "✓" : "✕"}</span>
      </button>
    </div>
  );
}

export function FilePicker({
  label,
  accept,
  onPick,
  previewUrl,
  initials,
  variant = "person",
  onRemove,
}: {
  label: string;
  accept: string;
  onPick: (file: File) => void;
  previewUrl: string | null;
  initials: string;
  variant?: "person" | "logo";
  onRemove?: () => void;
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) onPick(file);
    event.target.value = "";
  }

  return (
    <div className="media-picker">
      <div
        className={`avatar ${variant === "logo" ? "avatar-logo" : "avatar-person"} media-preview`}
        aria-hidden="true"
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewUrl} alt="" />
        ) : (
          initials
        )}
      </div>
      <div className="media-actions">
        <label className="btn btn-ghost file-btn">
          {label}
          <input type="file" accept={accept} onChange={handleChange} hidden />
        </label>
        {previewUrl && onRemove ? (
          <button type="button" className="btn btn-danger-ghost" onClick={onRemove}>
            Remove
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function LinkRow({
  title,
  subtitle,
  actionLabel = "Open",
  onClick,
  disabled = false,
}: {
  title: string;
  subtitle: string;
  actionLabel?: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="link-row">
      <div>
        <p className="link-title">{title}</p>
        <p className="link-sub">{subtitle}</p>
      </div>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={onClick}
        disabled={disabled}
      >
        {actionLabel}
      </button>
    </div>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return <div className="toast">{children}</div>;
}
