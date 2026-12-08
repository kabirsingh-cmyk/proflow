import Link from "next/link";
import { AuditFeed } from "@/components/god/AuditFeed";
import {
  godActiveSupport,
  godListAudit,
  godListFlags,
  godListTenants,
  requirePlatformOperator,
} from "@/lib/god/admin";

export default async function GodHomePage() {
  const gate = await requirePlatformOperator();
  if (!gate.ok) return null;

  const [tenants, flags, audit, support] = await Promise.all([
    godListTenants(),
    godListFlags(),
    godListAudit(8),
    godActiveSupport(),
  ]);

  return (
    <div className="god-page">
      <header className="god-hero">
        <p className="god-kicker">Platform operator</p>
        <h1>God admin</h1>
        <p className="god-lede">
          Tenant directory, audited support enter-as, and simple feature flags.
          Distinct from shop <code>/team</code> admin.
        </p>
      </header>

      <div className="god-stat-row">
        <Link href="/god/tenants" className="god-stat">
          <span className="god-stat-value">{tenants.length}</span>
          <span className="god-stat-label">Tenants</span>
        </Link>
        <Link href="/god/flags" className="god-stat">
          <span className="god-stat-value">{flags.length}</span>
          <span className="god-stat-label">Global flags</span>
        </Link>
        <div className="god-stat">
          <span className="god-stat-value">{support ? "1" : "0"}</span>
          <span className="god-stat-label">Active support</span>
        </div>
      </div>

      {support ? (
        <section className="god-callout">
          <h2>Support session live</h2>
          <p>
            You are entered as <strong>{support.org_name}</strong> (
            <code>{support.org_slug}</code>). Shop RLS includes this org via the
            support session claim.
          </p>
          <Link href="/" className="btn btn-primary">
            Open workspace
          </Link>
        </section>
      ) : null}

      <section className="god-section">
        <div className="god-section-head">
          <h2>Recent tenants</h2>
          <Link href="/god/tenants">View all</Link>
        </div>
        <ul className="god-simple-list">
          {tenants.slice(0, 5).map((t) => (
            <li key={t.id}>
              <Link href={`/god/tenants/${t.id}`}>
                <strong>{t.name}</strong>
                <span>
                  {t.slug} · {t.member_count} members
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="god-section">
        <div className="god-section-head">
          <h2>Recent audit</h2>
          <Link href="/god/audit">Full log</Link>
        </div>
        <AuditFeed entries={audit} />
      </section>
    </div>
  );
}
