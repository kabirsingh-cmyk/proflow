"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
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

type NavLink = {
  kind: "link";
  href: string;
  label: string;
  match?: (pathname: string, dispatchActive: boolean) => boolean;
};

type NavAction = {
  kind: "action";
  id: string;
  label: string;
  active: (pathname: string, dispatchActive: boolean) => boolean;
  onSelect: () => void;
};

type NavItem = NavLink | NavAction;

type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [intentOpen, setIntentOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getWorkspaceState,
  );
  const dispatchActive =
    pathname.startsWith("/schedule") && searchParams.get("view") === "dispatch";
  const isHome = pathname === "/";
  const isAuthRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth");

  useEffect(() => {
    setNavOpen(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    // Seed parts-loop demo job/quote once workspace is interactive.
    void import("@/lib/parts-requests").then((mod) => {
      mod.ensurePartsDemoSeeds();
      void mod.ensurePartsRequestsHydrated();
    });
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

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

  const groups: NavGroup[] = [
    {
      id: "today",
      label: "Today",
      items: [
        {
          kind: "link",
          href: "/",
          label: "Home",
          match: (path) => path === "/",
        },
      ],
    },
    {
      id: "day",
      label: "The day",
      items: [
        {
          kind: "link",
          href: "/schedule",
          label: "Schedule",
          match: (path, dispatch) => path.startsWith("/schedule") && !dispatch,
        },
        {
          kind: "action",
          id: "dispatch",
          label: "Dispatch",
          active: (_path, dispatch) => dispatch,
          onSelect: () =>
            router.push(`/schedule?view=dispatch&date=${todayIsoDate()}`),
        },
        {
          kind: "link",
          href: "/jobs",
          label: "Jobs",
          match: (path) => path.startsWith("/jobs"),
        },
      ],
    },
    {
      id: "pipeline",
      label: "Pipeline",
      items: [
        {
          kind: "link",
          href: "/assessments",
          label: "Assessments",
          match: (path) => path.startsWith("/assessments"),
        },
        {
          kind: "link",
          href: "/quotes",
          label: "Quotes",
          match: (path) => path.startsWith("/quotes"),
        },
        {
          kind: "link",
          href: "/invoices",
          label: "Invoices",
          match: (path) => path.startsWith("/invoices"),
        },
      ],
    },
    {
      id: "ops",
      label: "Ops",
      items: [
        {
          kind: "link",
          href: "/inventory",
          label: "Inventory",
          match: (path) => path.startsWith("/inventory"),
        },
        {
          kind: "link",
          href: "/parts-requests",
          label: "Parts queue",
          match: (path) => path.startsWith("/parts-requests"),
        },
        {
          kind: "link",
          href: "/checklists",
          label: "Checklists",
          match: (path) => path.startsWith("/checklists"),
        },
        {
          kind: "link",
          href: "/price-book",
          label: "Price book",
          match: (path) => path.startsWith("/price-book"),
        },
        {
          kind: "link",
          href: "/timesheets",
          label: "Timesheets",
          match: (path) => path.startsWith("/timesheets"),
        },
      ],
    },
    {
      id: "people",
      label: "People",
      items: [
        {
          kind: "link",
          href: "/customers",
          label: "Customers",
          match: (path) => path.startsWith("/customers"),
        },
        {
          kind: "link",
          href: "/team",
          label: "Team",
          match: (path) => path.startsWith("/team"),
        },
      ],
    },

    {
      id: "support",
      label: "Support",
      items: [
        {
          kind: "link",
          href: "/help",
          label: "Help",
          match: (path) => path.startsWith("/help"),
        },
      ],
    },
  ];

  const topbarTitle = isHome
    ? "Home"
    : pathname.startsWith("/help")
      ? "Help"
      : pathname.startsWith("/customers")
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
                    : pathname.startsWith("/inventory")
                      ? "Inventory"
                      : pathname.startsWith("/parts-requests")
                        ? "Parts queue"
                        : pathname.startsWith("/checklists")
                          ? "Checklists"
                          : pathname.startsWith("/price-book")
                            ? "Price book"
                            : pathname.startsWith("/timesheets")
                              ? "Timesheets"
                              : "Profile & settings";

  const topbarChip = isHome
    ? "Dispatch pulse"
    : pathname.startsWith("/help")
      ? "Docs"
      : pathname.startsWith("/customers")
        ? "CRM"
        : pathname.startsWith("/team")
          ? "Crew"
          : pathname.startsWith("/schedule")
            ? dispatchActive
              ? "Assign"
              : "Board"
            : pathname.startsWith("/jobs")
              ? "Ops"
              : pathname.startsWith("/assessments")
                ? "Visits"
                : pathname.startsWith("/quotes")
                  ? "Quotes"
                  : pathname.startsWith("/invoices")
                    ? "AR"
                    : pathname.startsWith("/inventory")
                      ? "Stock"
                      : pathname.startsWith("/parts-requests")
                        ? "Shop"
                        : pathname.startsWith("/checklists")
                          ? "Forms"
                          : pathname.startsWith("/price-book")
                            ? "Rates"
                            : pathname.startsWith("/timesheets")
                              ? "Costing"
                              : "Settings";

  function renderItem(item: NavItem) {
    if (item.kind === "action") {
      const active = item.active(pathname, dispatchActive);
      return (
        <button
          key={item.id}
          type="button"
          className={`nav-item nav-item-button${active ? " is-active" : ""}`}
          onClick={() => {
            item.onSelect();
            setNavOpen(false);
          }}
        >
          {item.label}
        </button>
      );
    }

    const active = item.match
      ? item.match(pathname, dispatchActive)
      : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={`nav-item${active ? " is-active" : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => setNavOpen(false)}
      >
        {item.label}
      </Link>
    );
  }

  const sidebar = (
    <>
      <Link href="/" className="brand" onClick={() => setNavOpen(false)}>
        <span className="brand-mark" aria-hidden="true">
          ◆
        </span>
        <span className="brand-word">Proflow</span>
      </Link>

      <nav className="nav" aria-label="Primary">
        {groups.map((group) => (
          <div key={group.id} className="nav-group">
            <p className="nav-group-label">{group.label}</p>
            <div className="nav-group-items">{group.items.map(renderItem)}</div>
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        {(workspace.orgName || workspace.orgSlug) && (
          <p className="sidebar-note">
            {workspace.orgName}
            {workspace.orgSlug ? (
              <>
                {workspace.orgName ? <br /> : null}
                Join <code>{workspace.orgSlug}</code>
              </>
            ) : null}
          </p>
        )}
        <div className="sidebar-account" aria-label="Account">
          <Link
            href="/profile"
            className={`nav-item${pathname.startsWith("/profile") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/profile") ? "page" : undefined}
            onClick={() => setNavOpen(false)}
          >
            Profile
          </Link>
          <button
            type="button"
            className="nav-item nav-item-button nav-signout"
            onClick={() => void signOut()}
          >
            Log out
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className={`app-shell${navOpen ? " nav-open" : ""}`}>
      <div className="atmosphere" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <aside className="sidebar sidebar-desktop">{sidebar}</aside>

      {navOpen ? (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <aside
        id="mobile-nav"
        className={`sidebar sidebar-drawer${navOpen ? " is-open" : ""}`}
        aria-hidden={!navOpen}
      >
        <div className="sidebar-drawer-head">
          <p className="sidebar-drawer-title">Menu</p>
          <button
            type="button"
            className="nav-close"
            aria-label="Close menu"
            onClick={() => setNavOpen(false)}
          >
            ✕
          </button>
        </div>
        {sidebar}
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-leading">
            <button
              type="button"
              className="nav-toggle"
              aria-expanded={navOpen}
              aria-controls="mobile-nav"
              onClick={() => setNavOpen((open) => !open)}
            >
              <span className="nav-toggle-bars" aria-hidden="true" />
              Menu
            </button>
            <div>
              <p className="eyebrow">Workspace</p>
              <p className="topbar-title">{topbarTitle}</p>
            </div>
          </div>
          <div className="topbar-chip">{topbarChip}</div>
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
