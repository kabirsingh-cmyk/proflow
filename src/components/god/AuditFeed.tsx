import type { GodAuditEntry } from "@/lib/god/admin";

function formatWhen(iso: string) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AuditFeed({ entries }: { entries: GodAuditEntry[] }) {
  return (
    <div className="god-audit">
      {entries.length === 0 ? (
        <p className="god-empty">No audited operator actions yet.</p>
      ) : (
        <ol className="god-audit-list">
          {entries.map((entry) => (
            <li key={entry.id} className="god-audit-item">
              <div className="god-audit-meta">
                <span className="god-audit-action">{entry.action}</span>
                <time dateTime={entry.created_at}>
                  {formatWhen(entry.created_at)}
                </time>
              </div>
              <p>
                <strong>{entry.actor_email || "unknown"}</strong>
                {entry.org_name ? (
                  <>
                    {" "}
                    · {entry.org_name}
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
