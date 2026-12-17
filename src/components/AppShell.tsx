"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { glyphForNavItem, NavGlyph } from "@/components/nav/NavGlyph";
import { PastDueBanner } from "@/components/billing/PastDueBanner";
import { SupportEnterBanner } from "@/components/support/SupportEnterBanner";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { IntentChooser } from "@/components/schedule/IntentChooser";
import { AskJobsFlow } from "@/components/ask/AskJobsFlow";
import { QuickCreate } from "@/components/schedule/QuickCreate";
import {
  can,
  capabilityForPath,
  membershipRoleLabel,
  type Capability,
} from "@/lib/permissions";
import {
  ensureBackofficeHydrated,
  getBackofficeProposals,
  getServerBackofficeProposals,
  subscribeBackofficeProposals,
} from "@/lib/backoffice";
import {
  getServerNavMoreOpen,
  getServerNavPinned,
  readNavMoreOpen,
  readNavPinned,
  subscribeNavMoreOpen,
  subscribeNavPinned,
  writeNavMoreOpen,
  writeNavPinned,
} from "@/lib/nav-prefs";
import { needsOnboarding } from "@/lib/onboarding";
import { todayIsoDate } from "@/lib/schedule";
import {
  dismissSaveNotice,
  ensureWorkspace,
  getServerWorkspaceState,
  getWorkspaceState,
  resetWorkspace,
  setDemoMembershipRole,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type NavLink = {
  kind: "link";
  href: string;
  label: string;
  capability: Capability;
  match?: (pathname: string, dispatchActive: boolean) => boolean;
};

type NavAction = {
  kind: "action";
  id: string;
  label: string;
  capability: Capability;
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
  const routeKey = `${pathname}?${searchParams.toString()}`;
  const [navMenu, setNavMenu] = useState({ routeKey, open: false });
  if (navMenu.routeKey !== routeKey) {
    setNavMenu({ routeKey, open: false });
  }
  const navOpen = navMenu.open;
  const setNavOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    setNavMenu((menu) => ({
      routeKey: menu.routeKey,
      open: typeof next === "function" ? next(menu.open) : next,
    }));
  };
  const sidebarPinned = useSyncExternalStore(
    subscribeNavPinned,
    readNavPinned,
    getServerNavPinned,
  );
  const moreOpenPref = useSyncExternalStore(
    subscribeNavMoreOpen,
    readNavMoreOpen,
    getServerNavMoreOpen,
  );
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );
  const backofficeProposals = useSyncExternalStore(
    subscribeBackofficeProposals,
    getBackofficeProposals,
    getServerBackofficeProposals,
  );
  const dispatchActive =
    pathname.startsWith("/schedule") && searchParams.get("view") === "dispatch";
  const isHome = pathname === "/";
  const isAuthRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/legal");
  const isOnboardingRoute = pathname.startsWith("/onboarding");
  const isPortalRoute = pathname.startsWith("/portal");
  const isGodRoute = pathname.startsWith("/god");
  const supportHint = searchParams.get("support");
  const [pastDue, setPastDue] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const roleEarly = workspace.membershipRole;
  const showExceptionNav = can(roleEarly, "nav.insights");
  const pendingExceptions = showExceptionNav
    ? backofficeProposals.filter((p) => {
        if (p.status !== "pending") return false;
        if (workspace.orgId && p.orgId && p.orgId !== workspace.orgId) {
          return false;
        }
        if (!workspace.orgId && p.orgId) return false;
        return true;
      }).length
    : 0;

  useEffect(() => {
    if (!showExceptionNav) return;
    void ensureBackofficeHydrated();
  }, [showExceptionNav, workspace.orgId]);

  useEffect(() => {
    if (!workspace.orgId || isAuthRoute || isPortalRoute || isGodRoute) {
      const clear = window.setTimeout(() => {
        setPastDue(false);
        setReadOnly(false);
      }, 0);
      return () => window.clearTimeout(clear);
    }
    let cancelled = false;
    void fetch("/api/billing/access", {
      headers: { "x-jobsflow-org-id": workspace.orgId },
    })
      .then(async (response) => {
        const body = (await response.json()) as {
          pastDue?: boolean;
          readOnly?: boolean;
        };
        if (!cancelled) {
          setPastDue(Boolean(response.ok && body.pastDue));
          setReadOnly(Boolean(response.ok && body.readOnly));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPastDue(false);
          setReadOnly(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.orgId, isAuthRoute, isPortalRoute, isGodRoute, pathname]);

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

  useEffect(() => {
    if (workspace.ready && workspace.portalOnly && !isPortalRoute && !isAuthRoute && !isGodRoute && !isOnboardingRoute) {
      router.replace("/portal");
    }
  }, [workspace.ready, workspace.portalOnly, isPortalRoute, isAuthRoute, isGodRoute, isOnboardingRoute, router]);

  // Jobber-style first-run gate for new empty owner orgs.
  useEffect(() => {
    if (!workspace.ready || isAuthRoute || isPortalRoute || isGodRoute) return;
    if (needsOnboarding(workspace)) {
      if (!isOnboardingRoute) router.replace("/onboarding");
      return;
    }
    if (isOnboardingRoute) {
      router.replace(`/schedule?date=${todayIsoDate()}`);
    }
  }, [
    workspace.ready,
    workspace.orgId,
    workspace.portalOnly,
    workspace.supportActive,
    workspace.membershipRole,
    workspace.settings.onboardingComplete,
    isAuthRoute,
    isPortalRoute,
    isGodRoute,
    isOnboardingRoute,
    router,
  ]);

  // After god "enter as", reload workspace onto the support org.
  useEffect(() => {
    if (!supportHint) return;
    if (workspace.supportActive && workspace.orgId === supportHint) return;
    void ensureWorkspace({ force: true, preferOrgId: supportHint }).then(() => {
      router.replace("/");
    });
  }, [supportHint, workspace.supportActive, workspace.orgId, router]);

  if (isAuthRoute || isOnboardingRoute || isPortalRoute || isGodRoute) {
    return <>{children}</>;
  }

  if (workspace.ready && workspace.portalOnly) {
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

  const role = roleEarly;
  const localPreview = workspace.ready && !workspace.orgId;

  // Jobber-calm primary (~8) + More overflow — capability preserved, chrome reduced.
  const primaryItemsAll: NavItem[] = [
    {
      kind: "link",
      href: "/",
      label: "Home",
      capability: "nav.home",
      match: (path) => path === "/",
    },
    {
      kind: "link",
      href: "/schedule",
      label: "Schedule",
      capability: "nav.schedule",
      // Schedule owns Month/Week/Day + Dispatch board; no separate rail item.
      match: (path) => path.startsWith("/schedule"),
    },
    {
      kind: "link",
      href: "/jobs",
      label: "Jobs",
      capability: "nav.jobs",
      match: (path) => path.startsWith("/jobs"),
    },
    {
      kind: "link",
      href: "/customers",
      label: "Customers",
      capability: "nav.customers",
      match: (path) => path.startsWith("/customers"),
    },
    {
      kind: "link",
      href: "/quotes",
      label: "Quotes",
      capability: "nav.quotes",
      match: (path) => path.startsWith("/quotes"),
    },
    {
      kind: "link",
      href: "/invoices",
      label: "Invoices",
      capability: "nav.invoices",
      match: (path) => path.startsWith("/invoices"),
    },
    {
      kind: "link",
      href: "/insights",
      label: "Insights",
      capability: "nav.insights",
      match: (path) => path.startsWith("/insights"),
    },
  ];

  const moreGroupsAll: NavGroup[] = [
    {
      id: "pipeline",
      label: "Pipeline",
      items: [
        {
          kind: "link",
          href: "/sales",
          label: "Sales board",
          capability: "nav.sales",
          match: (path) => path.startsWith("/sales"),
        },
        {
          kind: "link",
          href: "/assessments",
          label: "Assessments",
          capability: "nav.assessments",
          match: (path) => path.startsWith("/assessments"),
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
          capability: "nav.inventory",
          match: (path) => path.startsWith("/inventory"),
        },
        {
          kind: "link",
          href: "/expenses",
          label: "Expenses",
          capability: "nav.expenses",
          match: (path) => path.startsWith("/expenses"),
        },
        {
          kind: "link",
          href: "/parts-requests",
          label: "Parts queue",
          capability: "nav.parts",
          match: (path) => path.startsWith("/parts-requests"),
        },
        {
          kind: "link",
          href: "/checklists",
          label: "Checklists",
          capability: "nav.checklists",
          match: (path) => path.startsWith("/checklists"),
        },
        {
          kind: "link",
          href: "/price-book",
          label: "Price book",
          capability: "nav.priceBook",
          match: (path) => path.startsWith("/price-book"),
        },
        {
          kind: "link",
          href: "/timesheets",
          label: "Timesheets",
          capability: "nav.timesheets",
          match: (path) => path.startsWith("/timesheets"),
        },
        {
          kind: "link",
          href: "/activity",
          label: "Activity",
          capability: "nav.activity",
          match: (path) => path.startsWith("/activity"),
        },
      ],
    },
    {
      id: "people",
      label: "People",
      items: [
        {
          kind: "link",
          href: "/team",
          label: "Team",
          capability: "nav.team",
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
          href: "/support/portal",
          label: "Customer portal",
          capability: "nav.customers",
          match: (path) =>
            path.startsWith("/support/portal") || path.startsWith("/portal"),
        },
        {
          kind: "link",
          href: "/help",
          label: "Help",
          capability: "nav.help",
          match: (path) => path.startsWith("/help"),
        },
      ],
    },
  ];

  const primaryItems = primaryItemsAll.filter((item) =>
    can(role, item.capability),
  );
  const moreGroups = moreGroupsAll
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => can(role, item.capability)),
    }))
    .filter((group) => group.items.length > 0);
  const moreItemCount = moreGroups.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );

  const routeCapability = capabilityForPath(pathname);
  const deniedCapability: Capability | null =
    dispatchActive && !can(role, "nav.dispatch")
      ? "nav.dispatch"
      : routeCapability && !can(role, routeCapability)
        ? routeCapability
        : null;

  const topbarTitle = isHome
    ? "Home"
    : pathname.startsWith("/help")
      ? "Help"
      : pathname.startsWith("/customers")
        ? "Customers"
        : pathname.startsWith("/team")
          ? "Team"
          : pathname.startsWith("/schedule")
            ? "Schedule"
            : pathname.startsWith("/jobs")
              ? "Jobs"
              : pathname.startsWith("/sales")
                ? "Sales board"
                : pathname.startsWith("/assessments")
                  ? "Assessments"
                  : pathname.startsWith("/quotes")
                    ? "Quotes"
                    : pathname.startsWith("/invoices/batch")
                      ? "Ready to Invoice"
                      : pathname.startsWith("/invoices")
                        ? "Invoices"
                        : pathname.startsWith("/inventory")
                          ? "Inventory"
                          : pathname.startsWith("/expenses")
                            ? "Expenses"
                            : pathname.startsWith("/parts-requests")
                              ? "Parts queue"
                              : pathname.startsWith("/checklists")
                                ? "Checklists"
                                : pathname.startsWith("/price-book")
                                  ? "Price book"
                                  : pathname.startsWith("/timesheets")
                                    ? "Timesheets"
                                    : pathname.startsWith("/activity")
                                      ? "Activity"
                                      : pathname.startsWith("/insights")
                                        ? "Insights"
                                        : "Profile & settings";

  const topbarChip = isHome
    ? can(role, "nav.dispatch")
      ? "Dispatch pulse"
      : "Day pulse"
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
              : pathname.startsWith("/sales")
                ? "Kanban"
                : pathname.startsWith("/assessments")
                  ? "Visits"
                  : pathname.startsWith("/quotes")
                    ? "Quotes"
                    : pathname.startsWith("/invoices/batch")
                      ? "Batch"
                      : pathname.startsWith("/invoices")
                        ? "AR"
                        : pathname.startsWith("/inventory")
                          ? "Stock"
                          : pathname.startsWith("/expenses")
                            ? "OCR"
                            : pathname.startsWith("/parts-requests")
                              ? "Shop"
                              : pathname.startsWith("/checklists")
                                ? "Forms"
                                : pathname.startsWith("/price-book")
                                  ? "Rates"
                                  : pathname.startsWith("/timesheets")
                                    ? "Costing"
                                    : pathname.startsWith("/activity")
                                      ? "Flow"
                                      : pathname.startsWith("/insights")
                                        ? "Metrics"
                                        : "Settings";

  function itemIsActive(item: NavItem): boolean {
    if (item.kind === "action") {
      return item.active(pathname, dispatchActive);
    }
    return item.match
      ? item.match(pathname, dispatchActive)
      : pathname.startsWith(item.href);
  }

  const overflowActive = moreGroups.some((group) =>
    group.items.some(itemIsActive),
  );
  // Active overflow route keeps More open; otherwise honor saved pref.
  const moreOpen = overflowActive || moreOpenPref;

  function toggleMoreOpen() {
    if (overflowActive) {
      // Stay open while on an overflow page; still persist "prefer open".
      writeNavMoreOpen(true);
      return;
    }
    writeNavMoreOpen(!moreOpenPref);
  }

  function toggleSidebarPinned(
    event?: { currentTarget: HTMLButtonElement },
  ) {
    const next = !sidebarPinned;
    writeNavPinned(next);
    // Unpinning leaves focus on the control; :focus-within would keep the
    // hover-expand rail open — blur so the slim icon state is visible.
    if (!next) event?.currentTarget.blur();
  }

  function renderItem(item: NavItem) {
    const glyph = glyphForNavItem(item);
    if (item.kind === "action") {
      const active = itemIsActive(item);
      return (
        <button
          key={item.id}
          type="button"
          className={`nav-item nav-item-button${active ? " is-active" : ""}`}
          title={item.label}
          onClick={() => {
            item.onSelect();
            setNavOpen(false);
          }}
        >
          <NavGlyph name={glyph} />
          <span className="nav-item-label">{item.label}</span>
        </button>
      );
    }

    const active = itemIsActive(item);
    const insightsBadge =
      item.href === "/insights" && pendingExceptions > 0 ? (
        <span className="exception-nav-badge" aria-hidden="true">
          {pendingExceptions > 99 ? "99+" : pendingExceptions}
        </span>
      ) : null;
    return (
      <Link
        key={item.href}
        href={
          item.href === "/insights" ? "/insights#exception-desk" : item.href
        }
        className={`nav-item${active ? " is-active" : ""}`}
        aria-current={active ? "page" : undefined}
        title={item.label}
        onClick={() => setNavOpen(false)}
      >
        <NavGlyph name={glyph} />
        <span className="nav-item-label">
          {item.label}
          {insightsBadge}
        </span>
      </Link>
    );
  }

  const sidebar = (
    <>
      <div className="sidebar-head">
        <Link href="/" className="brand" onClick={() => setNavOpen(false)}>
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-word">Jobsflow</span>
        </Link>
        <button
          type="button"
          className="sidebar-pin"
          aria-pressed={sidebarPinned}
          aria-label={sidebarPinned ? "Unpin sidebar" : "Pin sidebar"}
          title={sidebarPinned ? "Unpin sidebar" : "Pin sidebar"}
          onClick={(event) => toggleSidebarPinned(event)}
        >
          <NavGlyph name={sidebarPinned ? "pin" : "unpin"} />
          <span className="sidebar-pin-label">
            {sidebarPinned ? "Unpin" : "Pin"}
          </span>
        </button>
      </div>

      <nav className="nav" aria-label="Primary">
        <div className="nav-primary">{primaryItems.map(renderItem)}</div>

        {moreItemCount > 0 ? (
          <div
            className={`nav-more${moreOpen ? " is-expanded" : " is-collapsed"}${
              overflowActive ? " has-active" : ""
            }`}
          >
            <button
              type="button"
              className="nav-item nav-item-button nav-more-toggle"
              aria-expanded={moreOpen}
              aria-controls="nav-more-panel"
              title="More"
              onClick={toggleMoreOpen}
            >
              <NavGlyph name="more" />
              <span className="nav-item-label">
                More
                <span className="nav-more-count" aria-hidden="true">
                  {moreItemCount}
                </span>
              </span>
              <NavGlyph name="chevron" className="nav-more-chevron" />
            </button>
            <div
              id="nav-more-panel"
              className="nav-more-panel"
              hidden={!moreOpen && sidebarPinned}
            >
              {moreGroups.map((group) => (
                <div key={group.id} className="nav-more-section">
                  <p className="nav-more-label">{group.label}</p>
                  <div className="nav-more-items">
                    {group.items.map(renderItem)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </nav>

      <div className="sidebar-foot">
        {workspace.ready && (workspace.orgName || workspace.orgSlug) ? (
          <p className="sidebar-note">
            {workspace.orgName}
            {workspace.orgSlug ? (
              <>
                {workspace.orgName ? <br /> : null}
                Join <code>{workspace.orgSlug}</code>
              </>
            ) : null}
          </p>
        ) : null}
        {workspace.ready && role ? (
          <p className="sidebar-role" aria-label="Membership role">
            Role · {membershipRoleLabel(role)}
          </p>
        ) : (
          <p className="sidebar-role" aria-hidden="true">
            &nbsp;
          </p>
        )}
        {localPreview ? (
          <label className="sidebar-role-switch">
            <span className="sidebar-role-switch-label">Preview as</span>
            <select
              className="field-control sidebar-role-select"
              value={role ?? "owner"}
              onChange={(event) => {
                const next = event.target.value;
                setDemoMembershipRole(
                  next === "owner" ||
                    next === "admin" ||
                    next === "office" ||
                    next === "tech"
                    ? next
                    : "owner",
                );
              }}
            >
              <option value="owner">Owner</option>
              <option value="admin">Admin</option>
              <option value="office">Office</option>
              <option value="tech">Field tech</option>
            </select>
          </label>
        ) : null}
        <div className="sidebar-account" aria-label="Account">
          <Link
            href="/profile"
            className={`nav-item${pathname.startsWith("/profile") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/profile") ? "page" : undefined}
            title="Profile"
            onClick={() => setNavOpen(false)}
          >
            <NavGlyph name="profile" />
            <span className="nav-item-label">Profile</span>
          </Link>
          <button
            type="button"
            className="nav-item nav-item-button nav-signout"
            title="Log out"
            onClick={() => void signOut()}
          >
            <NavGlyph name="logout" />
            <span className="nav-item-label">Log out</span>
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div
      className={`app-shell${navOpen ? " nav-open" : ""}${sidebarPinned ? "" : " sidebar-unpinned"}${workspace.supportActive ? " has-support-banner" : ""}`}
    >
      {workspace.supportActive && workspace.orgName && workspace.orgSlug ? (
        <SupportEnterBanner
          orgName={workspace.orgName}
          orgSlug={workspace.orgSlug}
        />
      ) : null}
      {pastDue && !isAuthRoute && !isPortalRoute && !isGodRoute ? (
        <PastDueBanner />
      ) : null}
      {readOnly && !pastDue && !isAuthRoute && !isPortalRoute && !isGodRoute ? (
        <div className="status-banner" role="status">
          <strong>Workspace is read-only. </strong>
          <span>The trial ended or the subscription was canceled. Choose a plan to make changes.</span>{" "}
          <a href="/profile#billing" className="btn btn-ghost">
            Plan &amp; billing
          </a>
        </div>
      ) : null}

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
              <p className="topbar-title">{topbarTitle}</p>
            </div>
          </div>
          <div className="topbar-trailing">
            <AskJobsFlow />
            {showExceptionNav ? (
              <Link
                href="/insights#exception-desk"
                className={`exception-nav-link${
                  pendingExceptions > 0 ? " has-pending" : ""
                }`}
                title={
                  pendingExceptions > 0
                    ? `${pendingExceptions} pending exception${
                        pendingExceptions === 1 ? "" : "s"
                      }`
                    : "Exception desk — no pending exceptions"
                }
              >
                Exceptions
                {pendingExceptions > 0 ? (
                  <span className="exception-nav-badge">
                    {pendingExceptions > 99 ? "99+" : pendingExceptions}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {topbarChip === "Board" ? null : (
              <div className="topbar-chip">{topbarChip}</div>
            )}
          </div>
        </header>
        <main className="content">
          {workspace.saveNotice ? (
            <div className="save-notice panel settings-panel" role="alert">
              <p>{workspace.saveNotice}</p>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={dismissSaveNotice}
              >
                Dismiss
              </button>
            </div>
          ) : null}
          {deniedCapability ? (
            <AccessDenied capability={deniedCapability} role={role} />
          ) : (
            children
          )}
        </main>
      </div>

      {can(role, "nav.dispatch") || can(role, "nav.quotes") ? (
        <QuickCreate />
      ) : null}

      {dispatchOpen && can(role, "nav.dispatch") ? (
        <DispatchModal
          onClose={() => setDispatchOpen(false)}
          onNewJob={() => {
            setDispatchOpen(false);
            setIntentOpen(true);
          }}
        />
      ) : null}
      {intentOpen &&
      (can(role, "nav.dispatch") || can(role, "nav.quotes")) ? (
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
