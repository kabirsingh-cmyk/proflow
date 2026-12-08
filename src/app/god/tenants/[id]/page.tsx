import Link from "next/link";
import { notFound } from "next/navigation";
import { FlagToggleList } from "@/components/god/FlagToggleList";
import {
  godGetTenant,
  godListFlags,
  requirePlatformOperator,
} from "@/lib/god/admin";
import { enterSupportAction } from "@/lib/god/actions";

function formatWhen(iso: string | null) {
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

export default async function GodTenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const gate = await requirePlatformOperator();
  if (!gate.ok) return null;

  const { id } = await params;
  const [tenant, flags] = await Promise.all([
    godGetTenant(id),
    godListFlags(id),
  ]);

  if (!tenant) notFound();

  return (
    <div className="god-page">
      <header className="god-hero god-hero-compact">
        <p className="god-kicker">
          <Link href="/god/tenants">Tenants</Link> / detail
        </p>
        <h1>{tenant.name}</h1>
        <p className="god-lede">
          <code>{tenant.slug}</code> · created {formatWhen(tenant.created_at)}
        </p>
        <form action={enterSupportAction} className="god-hero-actions">
          <input type="hidden" name="orgId" value={tenant.id} />
          <input type="hidden" name="note" value="tenant detail enter-as" />
          <button type="submit" className="btn btn-primary">
            Enter workspace as support
          </button>
        </form>
      </header>

      <div className="god-stat-row">
        <div className="god-stat">
          <span className="god-stat-value">{tenant.member_count}</span>
          <span className="god-stat-label">Members</span>
        </div>
        <div className="god-stat">
          <span className="god-stat-value">{tenant.customer_count}</span>
          <span className="god-stat-label">Customers</span>
        </div>
        <div className="god-stat">
          <span className="god-stat-value">{tenant.job_count}</span>
          <span className="god-stat-label">Jobs</span>
        </div>
      </div>

      <section className="god-section">
        <div className="god-section-head">
          <h2>Members</h2>
        </div>
        <div className="god-table-wrap">
          <table className="god-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {tenant.members.length === 0 ? (
                <tr>
                  <td colSpan={3} className="god-empty">
                    No members.
                  </td>
                </tr>
              ) : (
                tenant.members.map((m) => (
                  <tr key={m.user_id}>
                    <td>{m.email || m.user_id}</td>
                    <td>
                      <code>{m.role}</code>
                    </td>
                    <td>{formatWhen(m.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <FlagToggleList
        flags={flags}
        orgId={tenant.id}
        title="Org feature flags"
      />
    </div>
  );
}
