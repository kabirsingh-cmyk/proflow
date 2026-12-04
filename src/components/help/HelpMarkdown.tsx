export function HelpMarkdown({ html }: { html: string }) {
  return (
    <div
      className="help-prose"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
