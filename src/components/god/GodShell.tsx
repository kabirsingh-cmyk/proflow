"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { GodSupportSession } from "@/lib/god/admin";
import { exitSupportAction } from "@/lib/god/actions";

const NAV = [
  { href: "/god", label: "Overview", match: (p: string) => p === "/god" },
  {
    href: "/god/tenants",
    label: "Tenants",
    match: (p: string) => p.startsWith("/god/tenants"),
  },
  {
    href: "/god/flags",
    label: "Flags",
    match: (p: string) => p.startsWith("/god/flags"),
  },
  {
    href: "/god/audit",
    label: "Audit",
    match: (p: string) => p.startsWith("/god/audit"),
  },
] as const;

export function GodShell({
  children,
  email,
  support,
}: {
  children: React.ReactNode;
  email: string;
  support: GodSupportSession | null;
}) {
  const pathname = usePathname();

  return (
    <div className="god-shell">
      <div className="god-atmosphere" aria-hidden />
      <div className="god-grain" aria-hidden />

      {support ? (
        <div className="god-support-banner" role="status">
          <div>
            <strong>Support enter-as</strong>
            <span>
              {" "}
              · {support.org_name}{" "}
              <code>{support.org_slug}</code>
            </span>
          </div>
          <div className="god-support-actions">
            <Link href="/" className="btn btn-ghost god-banner-btn">
              Open workspace
            </Link>
            <form action={exitSupportAction}>
              <button type="submit" className="btn btn-primary god-banner-btn">
                Exit support
              </button>
            </form>
          </div>
        </div>
      ) : null}

      <aside className="god-sidebar">
        <Link href="/god" className="god-brand">
          <span className="god-brand-mark">G</span>
          <span>
            <span className="god-brand-name">Jobsflow God</span>
            <span className="god-brand-sub">Platform operator</span>
          </span>
        </Link>

        <nav className="god-nav" aria-label="God admin">
          {NAV.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`god-nav-link${active ? " is-active" : ""}`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="god-sidebar-foot">
          <p className="god-operator-email">{email}</p>
          <Link href="/" className="god-back-shop">
            ← Shop app
          </Link>
        </div>
      </aside>

      <main className="god-main">{children}</main>
    </div>
  );
}
