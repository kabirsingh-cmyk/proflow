"use client";

import { KeyboardEvent, useState } from "react";
import { uniqueTags } from "@/lib/customers";

export function TagsEditor({
  tags,
  suggestions,
  onChange,
  placeholder = "Add a tag",
}: {
  tags: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  const available = suggestions.filter(
    (suggestion) =>
      !tags.some((tag) => tag.toLowerCase() === suggestion.toLowerCase()),
  );

  function addTag(value: string) {
    const next = uniqueTags([...tags, value]);
    onChange(next);
    setDraft("");
  }

  function addDraft() {
    if (!draft.trim()) return;
    addTag(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addDraft();
  }

  return (
    <div className="tags-editor">
      <div className="chip-row">
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip is-selected"
            onClick={() =>
              onChange(tags.filter((item) => item.toLowerCase() !== tag.toLowerCase()))
            }
            title="Remove tag"
          >
            {tag} ×
          </button>
        ))}
      </div>
      {available.length > 0 ? (
        <div className="chip-row">
          <span className="field-hint">Suggested</span>
          {available.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              onClick={() => addTag(suggestion)}
            >
              + {suggestion}
            </button>
          ))}
        </div>
      ) : null}
      <div className="inline-add">
        <input
          className="field-control"
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="btn btn-ghost" onClick={addDraft}>
          Add
        </button>
      </div>
    </div>
  );
}
