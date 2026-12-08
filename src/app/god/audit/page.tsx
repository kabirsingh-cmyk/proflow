import { AuditFeed } from "@/components/god/AuditFeed";
import { godListAudit, requirePlatformOperator } from "@/lib/god/admin";

export default async function GodAuditPage() {
  const gate = await requirePlatformOperator();
  if (!gate.ok) return null;

  const entries = await godListAudit(100);

  return (
    <div className="god-page">
      <header className="god-hero god-hero-compact">
        <p className="god-kicker">Accountability</p>
        <h1>Audit log</h1>
        <p className="god-lede">
          Who entered or exited support, and who flipped flags — operator email,
          org, timestamp.
        </p>
      </header>

      <AuditFeed entries={entries} />
    </div>
  );
}
