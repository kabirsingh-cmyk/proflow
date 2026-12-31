"use client";

import { useEffect } from "react";

function isSavedOfflinePath(pathname: string): boolean {
  if (pathname === "/" || pathname === "/jobs") return true;
  if (/^\/schedule\/[^/]+\/?$/.test(pathname)) return true;
  const job = pathname.match(/^\/jobs\/([^/]+)\/?$/);
  return Boolean(job && job[1] !== "new");
}

let lastWarmKey = "";

async function warmTechPages() {
  const [{ getWorkspaceState }, visit, { isFieldTech }] = await Promise.all([
    import("@/lib/workspace/store"),
    import("@/lib/visit-offline"),
    import("@/lib/permissions"),
  ]);
  const workspace = getWorkspaceState();
  if (!workspace.ready) return;
  if (!isFieldTech(workspace.membershipRole) || !visit.visitOfflineCacheEnabled()) {
    lastWarmKey = "";
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  if (!("serviceWorker" in navigator)) return;
  const paths = [
    "/",
    "/jobs",
    ...visit.listCachedVisitJobs().map((job) => `/jobs/${job.id}`),
  ];
  const warmKey = paths.join("|");
  if (warmKey === lastWarmKey) return;
  lastWarmKey = warmKey;
  const registration = await navigator.serviceWorker.ready;
  const worker =
    registration.active || navigator.serviceWorker.controller || registration.waiting;
  worker?.postMessage({
    type: "jobsflow-visit-offline-tech",
    paths,
  });
}

function preloadVisitFlow() {
  void import("@/lib/flow");
}

export function VisitOfflineRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/visit-offline-sw.js").then(() => {
      void warmTechPages();
    });
    preloadVisitFlow();

    const onReady = () => {
      void warmTechPages();
    };
    let unsubscribe = () => {};
    void import("@/lib/workspace/store").then(({ subscribeWorkspace }) => {
      unsubscribe = subscribeWorkspace(onReady);
    });
    void import("@/lib/visit-offline").then(({ VISIT_OFFLINE_EVENT }) => {
      window.addEventListener(VISIT_OFFLINE_EVENT, onReady);
    });
    window.addEventListener("online", onReady);

    const onClick = (event: MouseEvent) => {
      if (navigator.onLine) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a");
      if (!link || link.target === "_blank") return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (!isSavedOfflinePath(url.pathname)) return;
      event.preventDefault();
      window.location.href = url.href;
    };
    document.addEventListener("click", onClick, true);

    return () => {
      unsubscribe();
      void import("@/lib/visit-offline").then(({ VISIT_OFFLINE_EVENT }) => {
        window.removeEventListener(VISIT_OFFLINE_EVENT, onReady);
      });
      window.removeEventListener("online", onReady);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
  return null;
}
