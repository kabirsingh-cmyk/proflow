"use client";

/** Post-ready catalog wait. WorkspaceBootStatus returns null once the workspace is ready. */
export function CatalogLoadStatus({
  loadingLabel,
  error,
}: {
  loadingLabel: string;
  error?: string | null;
}) {
  if (error) {
    return (
      <div className="empty-state">
        <h2>Couldn&apos;t load</h2>
        <p className="body-copy">{error}</p>
      </div>
    );
  }
  return <p className="body-copy">{loadingLabel}</p>;
}
