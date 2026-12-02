"use client";

import { FormEvent, useState } from "react";
import { uniqueTags } from "@/lib/customers";

export function TagsEditor({
  tags,
  suggestions,
  onChange,
}: {
  tags: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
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

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    addTag(draft);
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
      <form className="inline-add" onSubmit={onSubmit}>
        <input
          className="field-control"
          value={draft}
          placeholder="Add a tag"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="btn btn-ghost">
          Add
        </button>
      </form>
    </div>
  );
}
