import { Suspense } from "react";
import { TenantDirectory } from "@/components/god/TenantDirectory";
import { godListTenants, requirePlatformOperator } from "@/lib/god/admin";

export default async function GodTenantsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const gate = await requirePlatformOperator();
  if (!gate.ok) return null;

  const { q } = await searchParams;
  const tenants = await godListTenants(q ?? null);

  return (
    <div className="god-page">
      <header className="god-hero god-hero-compact">
        <p className="god-kicker">Directory</p>
        <h1>Tenants</h1>
        <p className="god-lede">
          All organizations. Enter-as opens an audited support session — no
          password copy.
        </p>
      </header>

      <Suspense fallback={<div className="god-empty">Loading…</div>}>
        <TenantDirectory tenants={tenants} />
      </Suspense>
    </div>
  );
}
