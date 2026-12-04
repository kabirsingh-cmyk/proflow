import { readFileSync } from "node:fs";
import { join } from "node:path";
import catalogJson from "./catalog.json";
import { markdownToHtml } from "./markdown";
import type { HelpArticle, HelpCatalog, HelpSection } from "./types";

const catalog = catalogJson as HelpCatalog;

export function getHelpCatalog(): HelpCatalog {
  return catalog;
}

export function getHelpSections(): HelpSection[] {
  return catalog.sections;
}

export function getHelpSection(sectionId: string): HelpSection | undefined {
  return catalog.sections.find((section) => section.id === sectionId);
}

export function getAllHelpSlugs(): string[] {
  return catalog.articles.map((article) => article.slug);
}

export function getHelpArticleMeta(slug: string) {
  return catalog.articles.find((article) => article.slug === slug);
}

export function loadHelpArticle(slug: string): HelpArticle | null {
  const meta = getHelpArticleMeta(slug);
  if (!meta) return null;

  const parts = meta.slug.split("/");
  const sectionId = parts[0];
  const articleFile = `${parts.slice(1).join("/")}.md`;
  const absolute = join(process.cwd(), "content", "help", sectionId, articleFile);
  let markdown = readFileSync(absolute, "utf8");
  // Hero already shows title + description — drop leading H1 and summary quote.
  markdown = markdown.replace(/^#\s+.+\n+/, "");
  markdown = markdown.replace(/^>\s+.+\n+/, "");
  const section = getHelpSection(meta.section);
  const html = markdownToHtml(markdown);

  return {
    slug: meta.slug,
    title: meta.title,
    description: meta.description,
    section: meta.section,
    sectionLabel: section?.label ?? meta.section,
    markdown,
    html,
  };
}

export function searchHelpArticles(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return catalog.articles;

  return catalog.articles.filter((article) => {
    const hay = `${article.title} ${article.description} ${article.slug}`.toLowerCase();
    return hay.includes(q) || q.split(/\s+/).every((part) => hay.includes(part));
  });
}

export function getAdjacentArticles(slug: string) {
  const index = catalog.articles.findIndex((article) => article.slug === slug);
  if (index < 0) return { prev: null, next: null };
  return {
    prev: index > 0 ? catalog.articles[index - 1] : null,
    next: index < catalog.articles.length - 1 ? catalog.articles[index + 1] : null,
  };
}
