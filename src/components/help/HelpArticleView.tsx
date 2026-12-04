import Link from "next/link";
import { HelpMarkdown } from "@/components/help/HelpMarkdown";
import type { HelpArticle } from "@/lib/help/types";

type Neighbor = {
  slug: string;
  title: string;
} | null;

export function HelpArticleView({
  article,
  prev,
  next,
}: {
  article: HelpArticle;
  prev: Neighbor;
  next: Neighbor;
}) {
  return (
    <article className="help-page help-article-page">
      <nav className="help-breadcrumb" aria-label="Breadcrumb">
        <Link href="/help">Help</Link>
        <span aria-hidden="true">/</span>
        <Link href={`/help#${article.section}`}>{article.sectionLabel}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{article.title}</span>
      </nav>

      <header className="help-article-hero">
        <p className="help-kicker">{article.sectionLabel}</p>
        <h1 className="help-title">{article.title}</h1>
        <p className="help-lede">{article.description}</p>
      </header>

      <HelpMarkdown html={article.html} />

      <nav className="help-pager" aria-label="Article pager">
        {prev ? (
          <Link href={`/help/${prev.slug}`} className="help-pager-link is-prev">
            <span className="help-pager-label">Previous</span>
            <span className="help-pager-title">{prev.title}</span>
          </Link>
        ) : (
          <span className="help-pager-link is-prev is-empty" />
        )}
        {next ? (
          <Link href={`/help/${next.slug}`} className="help-pager-link is-next">
            <span className="help-pager-label">Next</span>
            <span className="help-pager-title">{next.title}</span>
          </Link>
        ) : (
          <span className="help-pager-link is-next is-empty" />
        )}
      </nav>
    </article>
  );
}
