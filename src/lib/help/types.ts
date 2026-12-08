export type HelpArticleMeta = {
  slug: string;
  title: string;
  description: string;
};

export type HelpSection = {
  id: string;
  label: string;
  blurb: string;
  articles: HelpArticleMeta[];
};

export type HelpCatalog = {
  sections: HelpSection[];
  articles: Array<
    HelpArticleMeta & {
      section: string;
      path: string;
    }
  >;
};

export type HelpTocItem = {
  id: string;
  label: string;
};

export type HelpArticle = HelpArticleMeta & {
  section: string;
  sectionLabel: string;
  markdown: string;
  html: string;
  toc: HelpTocItem[];
};
