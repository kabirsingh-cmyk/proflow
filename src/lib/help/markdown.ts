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
  const safeHref = safeHelpUrl(href ?? "#");
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const external =
    /^https?:\/\//i.test(safeHref) && !safeHref.includes("/help/");
  const rel = external ? ' rel="noopener noreferrer" target="_blank"' : "";
  return `<a href="${escapeAttr(safeHref)}"${titleAttr}${rel}>${text}</a>`;
};

renderer.image = ({ href, title, text }: Tokens.Image) => {
  const src = safeHelpUrl((href ?? "").replace(/\\&/g, "&"));
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  const alt = escapeAttr(text || "");
  return `<figure class="help-figure"><img src="${escapeAttr(src)}" alt="${alt}"${titleAttr} loading="lazy" decoding="async" /><figcaption>${escapeHtml(text || "")}</figcaption></figure>`;
};

renderer.html = ({ text }: Tokens.HTML | Tokens.Tag) => escapeHtml(text);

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

function safeHelpUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "#";
  if (/^(https?:|mailto:|tel:|\/|#)/i.test(trimmed)) return trimmed;
  return "#";
}

const ALLOWED_TAGS = new Set([
  "a",
  "blockquote",
  "br",
  "code",
  "div",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
]);

const ALLOWED_ATTRS = new Set([
  "alt",
  "class",
  "decoding",
  "href",
  "id",
  "loading",
  "rel",
  "role",
  "src",
  "target",
  "title",
]);

/** Drop raw tags and event-handler attributes from help HTML. */
export function sanitizeHelpHtml(html: string): string {
  return html.replace(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (full.startsWith("</")) return `</${tag}>`;
    const attrs = String(rawAttrs).trim().replace(
      /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
      (_match, name: string, dq?: string, sq?: string, bare?: string) => {
        const attr = name.toLowerCase();
        const value = dq ?? sq ?? bare ?? "";
        if (attr === "start") {
          return tag === "ol" && /^\d+$/.test(value) ? ` start="${value}"` : "";
        }
        if (!ALLOWED_ATTRS.has(attr) || attr.startsWith("on")) return "";
        const decoded = value
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&");
        if (
          (attr === "href" || attr === "src") &&
          safeHelpUrl(decoded) === "#" &&
          decoded.trim() !== "#"
        ) {
          return "";
        }
        return ` ${attr}="${value}"`;
      },
    );
    const selfClosing = /\/>$/.test(full) || tag === "img" || tag === "br" || tag === "hr";
    return `<${tag}${attrs}${selfClosing ? " /" : ""}>`;
  });
}

type CalloutSlot = { token: string; html: string };

/** Convert GitHub-style callouts `> [!NOTE]` into help callout blocks. */
export function preprocessCallouts(markdown: string): {
  markdown: string;
  callouts: CalloutSlot[];
} {
  const lines = markdown.split("\n");
  const out: string[] = [];
  const callouts: CalloutSlot[] = [];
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
      ? sanitizeHelpHtml(marked.parse(innerMd, { async: false }) as string)
      : "";
    const label =
      kind === "TIP"
        ? "Tip"
        : kind === "WARNING" || kind === "CAUTION"
          ? "Warning"
          : kind === "IMPORTANT"
            ? "Important"
            : "Note";
    // Closing delimiter keeps SLOT_1 from matching inside SLOT_10.
    // Underscores stay intra-word, so markdown does not treat them as emphasis.
    const token = `HELP_CALLOUT_SLOT_${callouts.length}_END`;
    callouts.push({
      token,
      html: `<div class="help-callout help-callout-${kind.toLowerCase()}" role="note"><p class="help-callout-label">${label}</p>${innerHtml}</div>`,
    });
    out.push(token);
  }

  return { markdown: out.join("\n"), callouts };
}

export function markdownToHtml(markdown: string): string {
  const prepared = preprocessCallouts(markdown);
  let html = marked.parse(prepared.markdown, { async: false }) as string;
  html = sanitizeHelpHtml(html);
  for (const callout of prepared.callouts) {
    html = html.replaceAll(`<p>${callout.token}</p>`, () => callout.html);
    html = html.replaceAll(callout.token, () => callout.html);
  }
  return html;
}
