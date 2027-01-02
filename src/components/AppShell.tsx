"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { AccessDenied } from "@/components/auth/AccessDenied";
import { glyphForNavItem, NavGlyph } from "@/components/nav/NavGlyph";
import { PastDueBanner } from "@/components/billing/PastDueBanner";
import { SupportEnterBanner } from "@/components/support/SupportEnterBanner";
import { ScreenDataGate } from "@/components/workspace/ScreenDataGate";
import { DispatchModal } from "@/components/schedule/DispatchModal";
import { IntentChooser } from "@/components/schedule/IntentChooser";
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
  getServerNavPinned,
  readNavPinned,
  subscribeNavPinned,
  writeNavPinned,
} from "@/lib/nav-prefs";
import {
  capabilityForJobsView,
  jobsHrefForRole,
  jobsViewsForRole,
  parseJobsView,
  scheduleHrefForRole,
} from "@/lib/jobs-page";
import { canSeeSalesNav, salesHrefForRole } from "@/lib/sales-page";
import {
  getServerScheduleView,
  readScheduleView,
  subscribeScheduleView,
} from "@/lib/schedule-view-prefs";
import { needsOnboarding } from "@/lib/onboarding";
import { todayIsoDate } from "@/lib/schedule";
import {
  dismissFailedSaves,
  dismissSaveNotice,
  ensureWorkspace,
  getServerWorkspaceState,
  getWorkspaceState,
  resetWorkspace,
  retryFailedSaves,
  setDemoMembershipRole,
  subscribeWorkspace,
  workspaceFlushWaitingWork,
  workspaceHasUnsavedSaves,
} from "@/lib/workspace/store";
import { browserIsOffline } from "@/lib/visit-offline";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { clearAppLocalStorage } from "@/lib/auth/clear-app-storage";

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

/** List screens that already show a create button in the page header. */
function pageHasCreateButton(pathname: string): boolean {
  return (
    pathname === "/jobs/new" ||
    pathname === "/jobs" ||
    pathname === "/customers" ||
    pathname === "/invoices" ||
    pathname === "/sales" ||
    pathname === "/inventory" ||
    pathname === "/price-book" ||
    pathname === "/requests"
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [intentOpen, setIntentOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const rememberedScheduleView = useSyncExternalStore(
    subscribeScheduleView,
    readScheduleView,
    getServerScheduleView,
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
    pathname === "/jobs" && searchParams.get("view") === "dispatch";
  const isHome = pathname === "/";
  const isAuthRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/legal");
  const isOnboardingRoute = pathname.startsWith("/onboarding");
  const isPortalRoute = pathname.startsWith("/portal");
  const isCustomerUploadRoute =
    pathname.startsWith("/assessments/") && pathname.includes("/customer-upload");
  const isContactFormRoute = pathname.startsWith("/f/");
  const isCustomerLinkRoute = pathname.startsWith("/c/");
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
    if (!workspace.orgId || isAuthRoute || isPortalRoute || isCustomerUploadRoute || isContactFormRoute || isCustomerLinkRoute || isGodRoute) {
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
  }, [workspace.orgId, isAuthRoute, isPortalRoute, isCustomerUploadRoute, isContactFormRoute, isCustomerLinkRoute, isGodRoute, pathname]);

  useEffect(() => {
    // Seed parts-loop demo job/quote only after the workspace is ready.
    if (!workspace.ready) return;
    void import("@/lib/parts-requests").then((mod) => {
      mod.ensurePartsDemoSeeds();
      void mod.ensurePartsRequestsHydrated();
    });
  }, [workspace.ready, workspace.orgId, workspace.orgSlug]);

  useEffect(() => {
    if (!navOpen && !settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen, settingsOpen]);

  useEffect(() => {
    if (workspace.ready && workspace.portalOnly && !isPortalRoute && !isCustomerUploadRoute && !isContactFormRoute && !isCustomerLinkRoute && !isAuthRoute && !isGodRoute && !isOnboardingRoute) {
      router.replace("/portal");
    }
  }, [workspace.ready, workspace.portalOnly, isPortalRoute, isCustomerUploadRoute, isContactFormRoute, isCustomerLinkRoute, isAuthRoute, isGodRoute, isOnboardingRoute, router]);

  // Jobber-style first-run gate for new empty owner orgs.
  useEffect(() => {
    if (!workspace.ready || isAuthRoute || isPortalRoute || isCustomerUploadRoute || isContactFormRoute || isCustomerLinkRoute || isGodRoute) return;
    if (needsOnboarding(workspace)) {
      if (!isOnboardingRoute) router.replace("/onboarding");
      return;
    }
    if (isOnboardingRoute) {
      router.replace(`/jobs?view=day&date=${todayIsoDate()}`);
    }
  }, [
    workspace.ready,
    workspace.orgId,
    workspace.portalOnly,
    workspace.supportActive,
    workspace.membershipRole,
    workspace,
    isAuthRoute,
    isPortalRoute,
    isCustomerUploadRoute,
    isContactFormRoute,
    isCustomerLinkRoute,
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

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!workspaceHasUnsavedSaves()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  if (isAuthRoute || isGodRoute || isContactFormRoute || isCustomerLinkRoute) {
    return <>{children}</>;
  }

  // Portal chrome lives in the portal layout. Gate only the page body there
  // so PortalShell stays mounted while that customer's rows load.
  if (isPortalRoute) {
    return <>{children}</>;
  }

  if (isOnboardingRoute || isCustomerUploadRoute) {
    return (
      <Suspense fallback={<p className="body-copy">Loading…</p>}>
        <ScreenDataGate>{children}</ScreenDataGate>
      </Suspense>
    );
  }

  if (workspace.ready && workspace.portalOnly) {
    return (
      <Suspense fallback={<p className="body-copy">Loading…</p>}>
        <ScreenDataGate>{children}</ScreenDataGate>
      </Suspense>
    );
  }

  async function signOut() {
    if (browserIsOffline()) {
      window.alert(
        "You're offline. Connect to the internet to log out, so your work isn't lost.",
      );
      return;
    }
    await Promise.race([
      workspaceFlushWaitingWork(),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 5000);
      }),
    ]);
    if (
      workspaceHasUnsavedSaves() &&
      !window.confirm("Some changes haven't saved. Sign out anyway?")
    ) {
      return;
    }
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    resetWorkspace();
    clearAppLocalStorage();
    router.replace("/login");
    router.refresh();
  }

  const role = roleEarly;
  const localPreview = workspace.ready && !workspace.orgId;

  // Jobber-calm primary (~8) + More overflow — capability preserved, chrome reduced.
  const jobsView = parseJobsView(
    searchParams.get("view"),
    jobsViewsForRole(roleEarly),
    searchParams.toString(),
  );
  const onJobsList = pathname === "/jobs" && jobsView === "list";
  const onJobRecord = pathname.startsWith("/jobs/");

  const primaryItemsAll: NavItem[] = [
    {
      kind: "link",
      href: "/",
      label: "Dashboard",
      capability: "nav.home",
      match: (path) => path === "/" || path.startsWith("/insights"),
    },
    {
      kind: "link",
      href: "/jobs?view=day",
      label: "Schedule",
      capability: "nav.schedule",
      match: (path) =>
        path === "/schedule" ||
        (path === "/jobs" && !onJobsList),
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
      href: "/requests",
      label: "Requests",
      capability: "nav.sales",
      match: (path) => path.startsWith("/requests"),
    },
    {
      kind: "link",
      href: "/sales",
      label: "Quotes",
      capability: "nav.sales",
      match: (path) =>
        path.startsWith("/sales") ||
        path.startsWith("/quotes") ||
        path.startsWith("/assessments"),
    },
    {
      kind: "link",
      href: "/jobs?view=list",
      label: "Jobs",
      capability: "nav.jobs",
      match: (path) =>
        (path === "/jobs" && onJobsList) || path.startsWith("/jobs/"),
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
      href: "/payments",
      label: "Payments",
      capability: "nav.invoices",
      match: (path) => path.startsWith("/payments"),
    },
  ];

  const moreGroupsAll: NavGroup[] = [
    {
      id: "ops",
      label: "Ops",
      items: [
        {
          kind: "link",
          href: "/inventory",
          label: "Inventory",
          capability: "nav.inventory",
        },
        {
          kind: "link",
          href: "/price-book",
          label: "Price book",
          capability: "nav.priceBook",
        },
        {
          kind: "link",
          href: "/checklists",
          label: "Checklists",
          capability: "nav.checklists",
        },
        {
          kind: "link",
          href: "/timesheets",
          label: "Timesheets",
          capability: "nav.timesheets",
          match: (path) =>
            path.startsWith("/timesheets") ||
            path === "/time" ||
            path.startsWith("/time/"),
        },
        {
          kind: "link",
          href: "/expenses",
          label: "Expenses",
          capability: "nav.expenses",
        },
      ],
    },
  ];

  const primaryItems = primaryItemsAll
    .filter((item) =>
      item.kind === "link" &&
      (item.href === "/sales" || item.href === "/requests")
        ? canSeeSalesNav(role)
        : item.kind === "link" && item.label === "Jobs"
          ? can(role, "nav.jobs")
          : item.kind === "link" && item.label === "Schedule"
            ? can(role, "nav.schedule")
            : can(role, item.capability),
    )
    .map((item) =>
      item.kind === "link" && item.href.startsWith("/sales")
        ? { ...item, href: salesHrefForRole(role) }
        : item.kind === "link" && item.label === "Jobs"
          ? { ...item, href: jobsHrefForRole(role) }
          : item.kind === "link" && item.label === "Schedule"
            ? { ...item, href: scheduleHrefForRole(role, rememberedScheduleView) }
            : item,
    );
  const moreGroups = moreGroupsAll
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => can(role, item.capability)),
    }))
    .filter((group) => group.items.length > 0);
  const moreItemCount = moreGroups.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );

  const routeCapability = capabilityForPath(pathname);
  const timeTab = searchParams.get("tab");
  const deniedCapability: Capability | null =
    dispatchActive && !can(role, "nav.dispatch")
      ? "nav.dispatch"
      : pathname === "/jobs"
        ? can(role, capabilityForJobsView(jobsView))
          ? null
          : capabilityForJobsView(jobsView)
          : pathname === "/sales"
            ? canSeeSalesNav(role)
              ? null
              : "nav.sales"
          : pathname === "/time"
            ? timeTab === "receipts"
              ? can(role, "nav.expenses")
                ? null
                : "nav.expenses"
              : can(role, "nav.timesheets")
                ? null
                : can(role, "nav.expenses")
                  ? null
                  : "nav.timesheets"
          : routeCapability && !can(role, routeCapability)
            ? routeCapability
            : null;

  const topbarTitle = isHome
    ? "Dashboard"
    : pathname.startsWith("/help")
      ? "Help"
      : pathname.startsWith("/customers")
        ? "Customers"
        : pathname.startsWith("/team")
          ? "Team"
          : pathname.startsWith("/jobs/")
            ? "Jobs"
            : pathname.startsWith("/schedule/")
            ? "Jobs"
            : pathname.startsWith("/jobs")
              ? onJobsList
                ? "Jobs"
                : "Schedule"
              : pathname.startsWith("/requests")
                ? "Requests"
              : pathname.startsWith("/payments")
                ? "Payments"
              : pathname.startsWith("/sales")
                ? "Quotes"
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
                          : pathname.startsWith("/timesheets") ||
                              pathname === "/time" ||
                              pathname.startsWith("/time/")
                            ? "Timesheets"
                            : pathname.startsWith("/expenses")
                              ? "Expenses"
                            : pathname.startsWith("/checklists")
                                ? "Checklists"
                                : pathname.startsWith("/price-book")
                                  ? "Price book"
                                    : pathname.startsWith("/activity")
                                      ? "Activity"
                                        : pathname.startsWith("/insights")
                                        ? "Dashboard"
                                        : "Profile & settings";

  function itemIsActive(item: NavItem): boolean {
    if (item.kind === "action") {
      return item.active(pathname, dispatchActive);
    }
    return item.match
      ? item.match(pathname, dispatchActive)
      : pathname.startsWith(item.href);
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
      item.label === "Dashboard" && pendingExceptions > 0 ? (
        <span className="exception-nav-badge" aria-hidden="true">
          {pendingExceptions > 99 ? "99+" : pendingExceptions}
        </span>
      ) : null;
    return (
      <Link
        key={`${item.label}:${item.href}`}
        href={item.href}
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
        <Link
          href="/"
          className="brand"
          title={workspace.orgName || workspace.settings.businessName || "Jobsflow"}
          onClick={() => setNavOpen(false)}
        >
          <span className="brand-mark" aria-hidden="true">
            ◆
          </span>
          <span className="brand-copy">
            <span className="brand-word">Jobsflow</span>
            {workspace.ready && (workspace.orgName || workspace.settings.businessName) ? (
              <span className="brand-org">
                {workspace.orgName || workspace.settings.businessName}
              </span>
            ) : null}
          </span>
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
          <div className="nav-more is-expanded">
            <p className="nav-more-label">Operations</p>
            <div id="nav-more-panel" className="nav-more-panel">
              {moreGroups.flatMap((group) => group.items).map(renderItem)}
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
          <button
            type="button"
            className={`nav-item nav-item-button sidebar-settings-toggle${
              pathname.startsWith("/profile") ||
              pathname.startsWith("/help") ||
              pathname.startsWith("/team")
                ? " is-active"
                : ""
            }`}
            aria-expanded={settingsOpen}
            title="Settings"
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <NavGlyph name="settings" />
            <span className="nav-item-label">Settings</span>
            <NavGlyph name="chevron" className="nav-glyph sidebar-settings-chevron" />
          </button>
          {settingsOpen ? (
            <div className="sidebar-settings-menu" role="group" aria-label="Settings">
              {can(role, "nav.profile") ? (
                <Link
                  href="/profile"
                  className={`nav-item${pathname.startsWith("/profile") ? " is-active" : ""}`}
                  aria-current={pathname.startsWith("/profile") ? "page" : undefined}
                  title="Profile"
                  onClick={() => {
                    setSettingsOpen(false);
                    setNavOpen(false);
                  }}
                >
                  <NavGlyph name="profile" />
                  <span className="nav-item-label">Profile</span>
                </Link>
              ) : null}
              {can(role, "nav.team") ? (
                <Link
                  href="/team"
                  className={`nav-item${pathname.startsWith("/team") ? " is-active" : ""}`}
                  aria-current={pathname.startsWith("/team") ? "page" : undefined}
                  title="Team"
                  onClick={() => {
                    setSettingsOpen(false);
                    setNavOpen(false);
                  }}
                >
                  <NavGlyph name="team" />
                  <span className="nav-item-label">Team</span>
                </Link>
              ) : null}
              {can(role, "nav.help") ? (
                <Link
                  href="/help"
                  className={`nav-item${pathname.startsWith("/help") ? " is-active" : ""}`}
                  aria-current={pathname.startsWith("/help") ? "page" : undefined}
                  title="Help"
                  onClick={() => {
                    setSettingsOpen(false);
                    setNavOpen(false);
                  }}
                >
                  <NavGlyph name="help" />
                  <span className="nav-item-label">Help</span>
                </Link>
              ) : null}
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
          ) : null}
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
      {pastDue && !isAuthRoute && !isPortalRoute && !isCustomerUploadRoute && !isContactFormRoute && !isCustomerLinkRoute && !isGodRoute ? (
        <PastDueBanner />
      ) : null}
      {readOnly && !pastDue && !isAuthRoute && !isPortalRoute && !isCustomerUploadRoute && !isContactFormRoute && !isCustomerLinkRoute && !isGodRoute ? (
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
            <nav className="topbar-breadcrumb" aria-label="Breadcrumb">
              {onJobRecord && pathname !== "/jobs/new" ? (
                <>
                  <Link href="/jobs?view=list">Jobs</Link>
                  <span className="topbar-breadcrumb-sep" aria-hidden="true">
                    /
                  </span>
                  <span aria-current="page">Job</span>
                </>
              ) : (
                <span aria-current="page">{topbarTitle}</span>
              )}
            </nav>
          </div>
          <div className="topbar-trailing">
            {showExceptionNav ? (
              <Link
                href="/?tab=insights#exception-desk"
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
                <svg
                  className="exception-nav-icon"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                >
                  <path
                    d="M8 1.6 14.4 13.2H1.6L8 1.6Z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 6.2v3.2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                  <circle cx="8" cy="11.2" r="0.7" fill="currentColor" />
                </svg>
                {pendingExceptions > 0
                  ? `${pendingExceptions > 99 ? "99+" : pendingExceptions} exception${
                      pendingExceptions === 1 ? "" : "s"
                    }`
                  : "Exceptions"}
              </Link>
            ) : null}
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
          {workspace.failedSaveLabels?.length ? (
            <div className="save-notice panel settings-panel" role="alert">
              <p>{`Didn't save: ${workspace.failedSaveLabels.join(". ")}.`}</p>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={retryFailedSaves}
              >
                Retry
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={dismissFailedSaves}
              >
                Dismiss
              </button>
            </div>
          ) : null}
          {deniedCapability ? (
            <AccessDenied
              capability={deniedCapability}
              role={role}
              title={
                pathname.startsWith("/payments")
                  ? "Payments are office-only"
                  : undefined
              }
              body={
                pathname.startsWith("/payments")
                  ? "Field techs finish the visit; office records and reviews collected payments."
                  : undefined
              }
            />
          ) : (
            <ScreenDataGate>{children}</ScreenDataGate>
          )}
        </main>
      </div>

      {(can(role, "nav.dispatch") || can(role, "nav.quotes")) &&
      !pageHasCreateButton(pathname) ? (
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
