import Link from "next/link";
import { HelpMarkdown } from "@/components/help/HelpMarkdown";
import type { HelpArticle, HelpArticleMeta, HelpTocItem } from "@/lib/help/types";

type Neighbor = {
  slug: string;
  title: string;
} | null;

export function HelpArticleView({
  article,
  prev,
  next,
  siblings,
}: {
  article: HelpArticle;
  prev: Neighbor;
  next: Neighbor;
  siblings: HelpArticleMeta[];
}) {
  const otherSiblings = siblings.filter((item) => item.slug !== article.slug);
  const toc = article.toc;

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

      <div className="help-article-layout">
        {toc.length > 0 || otherSiblings.length > 0 ? (
          <aside className="help-aside" aria-label="Article navigation">
            {toc.length > 0 ? (
              <nav className="help-toc" aria-label="On this page">
                <p className="help-aside-label">On this page</p>
                <ol>
                  {toc.map((item: HelpTocItem) => (
                    <li key={item.id}>
                      <a href={`#${item.id}`}>{item.label}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}
            {otherSiblings.length > 0 ? (
              <nav className="help-siblings" aria-label="More in this section">
                <p className="help-aside-label">In {article.sectionLabel}</p>
                <ul>
                  {otherSiblings.map((item) => (
                    <li key={item.slug}>
                      <Link href={`/help/${item.slug}`}>{item.title}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
          </aside>
        ) : null}

        <div className="help-article-main">
          <HelpMarkdown html={article.html} />
        </div>
      </div>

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
