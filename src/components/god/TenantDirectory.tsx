"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import type { GodTenantSummary } from "@/lib/god/admin";
import { enterSupportAction } from "@/lib/god/actions";
import { ClickableRow } from "@/components/ClickableRow";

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

export function TenantDirectory({ tenants }: { tenants: GodTenantSummary[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initial = searchParams.get("q") || "";
  const [q, setQ] = useState(initial);
  const [pending, startTransition] = useTransition();

  function onSearch(event: React.FormEvent) {
    event.preventDefault();
    const next = q.trim();
    startTransition(() => {
      router.push(next ? `/god/tenants?q=${encodeURIComponent(next)}` : "/god/tenants");
    });
  }

  return (
    <div className="god-tenants">
      <form className="god-search" onSubmit={onSearch}>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or slug"
          aria-label="Search tenants"
        />
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Searching…" : "Search"}
        </button>
      </form>

      <div className="god-table-wrap">
        <table className="god-table">
          <thead>
            <tr>
              <th>Tenant</th>
              <th>Slug</th>
              <th>Members</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tenants.length === 0 ? (
              <tr>
                <td colSpan={5} className="god-empty">
                  No tenants match.
                </td>
              </tr>
            ) : (
              tenants.map((t) => (
                <ClickableRow as="tr" key={t.id} href={`/god/tenants/${t.id}`}>
                  <td>
                    <Link href={`/god/tenants/${t.id}`} className="god-tenant-name">
                      {t.name}
                    </Link>
                  </td>
                  <td>
                    <code>{t.slug}</code>
                  </td>
                  <td>{t.member_count}</td>
                  <td>{formatWhen(t.created_at)}</td>
                  <td className="god-row-actions">
                    <Link href={`/god/tenants/${t.id}`} className="btn btn-ghost">
                      Open
                    </Link>
                    <form action={enterSupportAction}>
                      <input type="hidden" name="orgId" value={t.id} />
                      <input type="hidden" name="note" value="directory enter-as" />
                      <button type="submit" className="btn btn-primary">
                        Enter as
                      </button>
                    </form>
                  </td>
                </ClickableRow>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
