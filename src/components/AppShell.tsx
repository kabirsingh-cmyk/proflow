"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useSyncExternalStore, useState } from "react";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { IntentChooser } from "@/components/schedule/IntentChooser";
import { QuickCreate } from "@/components/schedule/QuickCreate";
import { todayIsoDate } from "@/lib/schedule";
import {
  getWorkspaceState,
  resetWorkspace,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const NAV = [
  { href: "/profile", label: "Profile", ready: true },
  { href: "/customers", label: "Customers", ready: true },
  { href: "/team", label: "Team", ready: true },
  { href: "/schedule", label: "Schedule", ready: true },
  { href: "/jobs", label: "Jobs", ready: true },
  { href: "/assessments", label: "Assessments", ready: true },
  { href: "/quotes", label: "Quotes", ready: true },
  { href: "/invoices", label: "Invoices", ready: true },
] as const;

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [intentOpen, setIntentOpen] = useState(false);
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const dispatchActive =
    pathname.startsWith("/schedule") && searchParams.get("view") === "dispatch";
  const isAuthRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth");

  if (isAuthRoute) {
    return <>{children}</>;
  }

  async function signOut() {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    resetWorkspace();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="app-shell">
      <div className="atmosphere" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <aside className="sidebar">
        <Link href="/profile" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Proflow</span>
        </Link>

        <nav className="nav" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.ready &&
              pathname.startsWith(item.href) &&
              !(item.href === "/schedule" && dispatchActive);
            if (!item.ready) {
              return (
                <span key={item.label} className="nav-item nav-item-soon">
                  <span>{item.label}</span>
                  <span className="soon">Soon</span>
                </span>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-item${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {item.label}
              </Link>
            );
          })}
          <button
            type="button"
            className={`nav-item nav-item-button${dispatchActive ? " is-active" : ""}`}
            onClick={() =>
              router.push(`/schedule?view=dispatch&date=${todayIsoDate()}`)
            }
          >
            Dispatch
          </button>
        </nav>

        <p className="sidebar-note">
          {workspace.orgName
            ? `${workspace.orgName} · shared org data`
            : "Field service ops for crews that want the day to run itself."}
          {workspace.orgSlug ? (
            <>
              <br />
              Join code: <code>{workspace.orgSlug}</code>
            </>
          ) : null}
        </p>
        {workspace.userEmail ? (
          <button type="button" className="nav-item nav-item-button" onClick={() => void signOut()}>
            Sign out
          </button>
        ) : null}
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div>
            <p className="eyebrow">Workspace</p>
            <p className="topbar-title">
              {pathname.startsWith("/customers")
                ? "Customers"
                : pathname.startsWith("/team")
                  ? "Team"
                  : pathname.startsWith("/schedule")
                    ? dispatchActive
                      ? "Dispatch"
                      : "Schedule"
                    : pathname.startsWith("/jobs")
                      ? "Jobs"
                      : pathname.startsWith("/assessments")
                        ? "Assessments"
                        : pathname.startsWith("/quotes")
                          ? "Quotes"
                          : pathname.startsWith("/invoices")
                            ? "Invoices"
                            : "Profile & settings"}
            </p>
          </div>
          <div className="topbar-chip">
            {pathname.startsWith("/customers")
              ? "CRM slice"
              : pathname.startsWith("/team")
                ? "Crew slice"
                : pathname.startsWith("/schedule")
                  ? dispatchActive
                    ? "Multi-crew assign"
                    : "Dispatch slice"
                  : pathname.startsWith("/jobs")
                    ? "Ops list"
                    : pathname.startsWith("/assessments")
                      ? "Visit slice"
                      : pathname.startsWith("/quotes")
                        ? "Quote slice"
                        : pathname.startsWith("/invoices")
                          ? "AR slice"
                          : "ProBase parity"}
          </div>
        </header>
        <main className="content">{children}</main>
      </div>

      <QuickCreate />

      {dispatchOpen ? (
        <DispatchModal
          onClose={() => setDispatchOpen(false)}
          onNewJob={() => {
            setDispatchOpen(false);
            setIntentOpen(true);
          }}
        />
      ) : null}
      {intentOpen ? (
        <IntentChooser onClose={() => setIntentOpen(false)} />
      ) : null}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="app-shell">{children}</div>}>
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
