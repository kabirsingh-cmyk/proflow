"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import type { HelpArticleMeta, HelpSection } from "@/lib/help/types";

type FlatArticle = {
  slug: string;
  title: string;
  description: string;
  sectionId: string;
  sectionLabel: string;
};

export function HelpHome({
  sections,
  startHere,
}: {
  sections: HelpSection[];
  startHere: HelpArticleMeta[];
}) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);

  const flat = useMemo<FlatArticle[]>(
    () =>
      sections.flatMap((section) =>
        section.articles.map((article) => ({
          ...article,
          sectionId: section.id,
          sectionLabel: section.label,
        })),
      ),
    [sections],
  );

  const filtered = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    if (!q) return null;
    const parts = q.split(/\s+/).filter(Boolean);
    return flat.filter((article) => {
      const hay =
        `${article.title} ${article.description} ${article.sectionLabel}`.toLowerCase();
      return parts.every((part) => hay.includes(part));
    });
  }, [deferred, flat]);

  const total = flat.length;
  const searching = Boolean(deferred.trim());

  return (
    <div className="help-page">
      <header className="help-hero">
        <p className="help-kicker">Help</p>
        <h1 className="help-title">Jobsflow Help</h1>
        <p className="help-lede">
          Field-service guide — {total} articles across getting started,
          customers, scheduling, visits, team, billing, and support.
        </p>
        <label className="help-search">
          <span className="sr-only">Search help</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search help…"
            autoComplete="off"
          />
        </label>
        {!searching && sections.length > 0 ? (
          <nav className="help-jump" aria-label="Help sections">
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`} className="help-jump-link">
                {section.label}
              </a>
            ))}
          </nav>
        ) : null}
      </header>

      {filtered ? (
        <section className="help-results" aria-live="polite">
          <p className="help-results-meta">
            {filtered.length} result{filtered.length === 1 ? "" : "s"} for “
            {deferred.trim()}”
          </p>
          {filtered.length === 0 ? (
            <div className="help-empty">
              <p className="help-empty-title">No articles match that search.</p>
              <p className="help-empty-copy">
                Try a shorter word, or clear search and jump a section below.
              </p>
              <button
                type="button"
                className="help-empty-clear"
                onClick={() => setQuery("")}
              >
                Clear search
              </button>
            </div>
          ) : (
            <ul className="help-article-list">
              {filtered.map((article) => (
                <li key={article.slug}>
                  <Link
                    href={`/help/${article.slug}`}
                    className="help-article-link"
                  >
                    <span className="help-article-section">
                      {article.sectionLabel}
                    </span>
                    <span className="help-article-title">{article.title}</span>
                    <span className="help-article-desc">
                      {article.description}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          {startHere.length > 0 ? (
            <section className="help-start" aria-label="Start here">
              <div className="help-section-head">
                <h2>Start here</h2>
                <p>Common Jobsflow topics — open one, or browse by section.</p>
              </div>
              <ul className="help-start-list">
                {startHere.map((article) => (
                  <li key={article.slug}>
                    <Link
                      href={`/help/${article.slug}`}
                      className="help-start-link"
                    >
                      <span className="help-article-title">{article.title}</span>
                      <span className="help-article-desc">
                        {article.description}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="help-sections">
            {sections.map((section, index) => (
              <section
                key={section.id}
                id={section.id}
                className="help-section"
                style={{ ["--help-i" as string]: String(index) }}
              >
                <div className="help-section-head">
                  <h2>{section.label}</h2>
                  <p>{section.blurb}</p>
                </div>
                <ul className="help-article-list">
                  {section.articles.map((article) => (
                    <li key={article.slug}>
                      <Link
                        href={`/help/${article.slug}`}
                        className="help-article-link"
                      >
                        <span className="help-article-title">{article.title}</span>
                        <span className="help-article-desc">
                          {article.description}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
