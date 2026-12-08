"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { displayName } from "@/lib/customers";
import {
  getPortalContext,
  getServerPortalContext,
  portalAttention,
  setPortalCustomerId,
  subscribePortal,
} from "@/lib/portal";
import {
  getWorkspaceState,
  resetWorkspace,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const NAV = [
  { href: "/portal", label: "Home", match: (path: string) => path === "/portal" },
  {
    href: "/portal/jobs",
    label: "Jobs",
    match: (path: string) => path.startsWith("/portal/jobs"),
  },
  {
    href: "/portal/quotes",
    label: "Quotes",
    match: (path: string) => path.startsWith("/portal/quotes"),
  },
  {
    href: "/portal/invoices",
    label: "Invoices",
    match: (path: string) => path.startsWith("/portal/invoices"),
  },
  {
    href: "/portal/account",
    label: "Account",
    match: (path: string) => path.startsWith("/portal/account"),
  },
] as const;

export function PortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const asCustomer = searchParams.get("as");

  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const portal = useSyncExternalStore(
    subscribePortal,
    () => getPortalContext(asCustomer),
    () => getServerPortalContext(),
  );

  useEffect(() => {
    if (asCustomer) {
      setPortalCustomerId(asCustomer);
    }
  }, [asCustomer]);

  useEffect(() => {
    if (!workspace.ready) return;
    if (workspace.portalOnly && !pathname.startsWith("/portal")) {
      router.replace("/portal");
    }
  }, [workspace.ready, workspace.portalOnly, pathname, router]);

  const attention = useMemo(() => portalAttention(portal), [portal]);

  const contactBits = useMemo(() => {
    const bits: { label: string; href: string }[] = [];
    if (portal.settings.businessPhone) {
      const phone = portal.settings.businessPhone.replace(/[^\d+]/g, "");
      bits.push({
        label: `Call ${portal.settings.ownerName.split(" ")[0] || "us"}`,
        href: `tel:${phone}`,
      });
      bits.push({
        label: "Text",
        href: `sms:${phone}`,
      });
    }
    if (portal.settings.businessEmail) {
      bits.push({
        label: "Email",
        href: `mailto:${portal.settings.businessEmail}`,
      });
    }
    return bits;
  }, [portal.settings]);

  function navBadge(href: string): number | null {
    if (href === "/portal/quotes" && attention.awaitingQuoteCount > 0) {
      return attention.awaitingQuoteCount;
    }
    if (href === "/portal/invoices" && attention.openInvoiceCount > 0) {
      return attention.openInvoiceCount;
    }
    return null;
  }

  async function signOut() {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    resetWorkspace();
    router.replace("/login?next=/portal");
    router.refresh();
  }

  return (
    <div className="portal-shell">
      <div className="portal-atmosphere" aria-hidden="true" />
      <div className="portal-grain" aria-hidden="true" />

      <header className="portal-top">
        <div className="portal-brand">
          {portal.settings.logoDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portal.settings.logoDataUrl}
              alt=""
              className="portal-logo"
            />
          ) : (
            <span className="portal-mark" aria-hidden="true">
              ◆
            </span>
          )}
          <div>
            <p className="portal-kicker">Customer portal</p>
            <h1 className="portal-business">{portal.businessName}</h1>
          </div>
        </div>

        <div className="portal-top-actions">
          {contactBits.length ? (
            <details className="portal-contact">
              <summary className="btn btn-ghost portal-contact-trigger">
                Contact us
              </summary>
              <div className="portal-contact-sheet">
                {contactBits.map((bit) => (
                  <a key={bit.href + bit.label} href={bit.href} className="btn">
                    {bit.label}
                  </a>
                ))}
              </div>
            </details>
          ) : null}
          {!portal.portalOnly ? (
            <Link href="/" className="btn btn-ghost">
              Staff app
            </Link>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            Log out
          </button>
        </div>
      </header>

      <nav className="portal-nav" aria-label="Portal">
        {NAV.map((item) => {
          const badge = navBadge(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`portal-nav-item${item.match(pathname) ? " is-active" : ""}`}
              aria-current={item.match(pathname) ? "page" : undefined}
            >
              <span>{item.label}</span>
              {badge != null ? (
                <span className="portal-nav-badge" aria-label={`${badge} open`}>
                  {badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {portal.canPickCustomer ? (
        <div className="portal-picker">
          <label className="portal-picker-label">
            Preview as customer
            <select
              className="field-control"
              value={portal.customer?.id ?? ""}
              onChange={(event) => {
                const next = event.target.value;
                setPortalCustomerId(next || null);
                router.replace(next ? `${pathname}?as=${next}` : pathname);
              }}
            >
              {portal.customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {displayName(customer)}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <main className="portal-main">{children}</main>
    </div>
  );
}
