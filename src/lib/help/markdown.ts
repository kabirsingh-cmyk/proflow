import { marked, type Tokens } from "marked";

const renderer = new marked.Renderer();

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

renderer.heading = function heading({ tokens, depth }: Tokens.Heading) {
  const text = this.parser.parseInline(tokens);
  const plain = text.replace(/<[^>]+>/g, "");
  const id = slugifyHeading(plain);
  const idAttr = id ? ` id="${escapeAttr(id)}"` : "";
  return `<h${depth}${idAttr}>${text}</h${depth}>\n`;
};

renderer.link = ({ href, title, text }: Tokens.Link) => {
  const safeHref = href ?? "#";
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const external =
    /^https?:\/\//i.test(safeHref) && !safeHref.includes("/help/");
  const rel = external ? ' rel="noopener noreferrer" target="_blank"' : "";
  return `<a href="${escapeAttr(safeHref)}"${titleAttr}${rel}>${text}</a>`;
};

renderer.image = ({ href, title, text }: Tokens.Image) => {
  const src = (href ?? "").replace(/\\&/g, "&");
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const alt = escapeAttr(text || "");
  return `<figure class="help-figure"><img src="${escapeAttr(src)}" alt="${alt}"${titleAttr} loading="lazy" decoding="async" /><figcaption>${escapeHtml(text || "")}</figcaption></figure>`;
};

marked.setOptions({
  gfm: true,
  breaks: false,
  renderer,
});

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Convert GitHub-style callouts `> [!NOTE]` into help callout blocks. */
export function preprocessCallouts(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const match = lines[i].match(/^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*$/i);
    if (!match) {
      out.push(lines[i]);
      i += 1;
      continue;
    }

    const kind = match[1].toUpperCase();
    i += 1;
    // optional blank blockquote line
    if (i < lines.length && /^>\s*$/.test(lines[i])) i += 1;

    const body: string[] = [];
    while (i < lines.length && /^>/.test(lines[i])) {
      body.push(lines[i].replace(/^>\s?/, ""));
      i += 1;
    }

    const innerMd = body.join("\n").trim();
    const innerHtml = innerMd
      ? (marked.parse(innerMd, { async: false }) as string)
      : "";
    const label =
      kind === "TIP"
        ? "Tip"
        : kind === "WARNING" || kind === "CAUTION"
          ? "Warning"
          : kind === "IMPORTANT"
            ? "Important"
            : "Note";
    out.push(
      `<div class="help-callout help-callout-${kind.toLowerCase()}" role="note"><p class="help-callout-label">${label}</p>${innerHtml}</div>`,
    );
  }

  return out.join("\n");
}

export function markdownToHtml(markdown: string): string {
  const prepared = preprocessCallouts(markdown);
  return marked.parse(prepared, { async: false }) as string;
}
