import { readFileSync } from "node:fs";
import { join } from "node:path";
import catalogJson from "./catalog.json";
import { markdownToHtml } from "./markdown";
import type {
  HelpArticle,
  HelpArticleMeta,
  HelpCatalog,
  HelpSection,
  HelpTocItem,
} from "./types";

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

export function getSectionArticles(sectionId: string): HelpArticleMeta[] {
  return getHelpSection(sectionId)?.articles ?? [];
}

/** Featured “Start here” topics for Help home — must exist in catalog. */
export const HELP_START_HERE_SLUGS = [
  "getting-started/creating-your-account",
  "getting-started/navigation",
  "scheduling/weekly-schedule",
  "billing/invoices",
  "billing/insights",
] as const;

export function getHelpStartHere(): HelpArticleMeta[] {
  return HELP_START_HERE_SLUGS.map((slug) => getHelpArticleMeta(slug)).filter(
    (article): article is NonNullable<typeof article> => Boolean(article),
  );
}

function extractToc(markdown: string): HelpTocItem[] {
  const toc: HelpTocItem[] = [];
  const seen = new Set<string>();
  for (const line of markdown.split("\n")) {
    const match = line.match(/^##\s+(.+)$/);
    if (!match) continue;
    const label = match[1].replace(/[#*_`]/g, "").trim();
    if (!label || /^overview$/i.test(label) || /^next steps$/i.test(label)) {
      continue;
    }
    const id = label
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    toc.push({ id, label });
  }
  return toc;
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
  const toc = extractToc(markdown);

  return {
    slug: meta.slug,
    title: meta.title,
    description: meta.description,
    section: meta.section,
    sectionLabel: section?.label ?? meta.section,
    markdown,
    html,
    toc,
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
