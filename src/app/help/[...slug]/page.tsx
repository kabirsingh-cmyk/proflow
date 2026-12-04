import { notFound } from "next/navigation";
import { HelpArticleView } from "@/components/help/HelpArticleView";
import {
  getAdjacentArticles,
  getAllHelpSlugs,
  loadHelpArticle,
} from "@/lib/help/catalog";

type PageProps = {
  params: Promise<{ slug: string[] }>;
};

export function generateStaticParams() {
  return getAllHelpSlugs().map((slug) => ({
    slug: slug.split("/"),
  }));
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const article = loadHelpArticle(slug.join("/"));
  if (!article) return { title: "Help · Proflow" };
  return {
    title: `${article.title} · Help · Proflow`,
    description: article.description,
  };
}

export default async function HelpArticlePage({ params }: PageProps) {
  const { slug } = await params;
  const key = slug.join("/");
  const article = loadHelpArticle(key);
  if (!article) notFound();

  const { prev, next } = getAdjacentArticles(key);

  return (
    <HelpArticleView
      article={article}
      prev={prev ? { slug: prev.slug, title: prev.title } : null}
      next={next ? { slug: next.slug, title: next.title } : null}
    />
  );
}
