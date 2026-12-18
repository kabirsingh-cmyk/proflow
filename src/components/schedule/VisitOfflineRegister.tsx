"use client";

import { useEffect } from "react";

export function VisitOfflineRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/visit-offline-sw.js");
  }, []);
  return null;
}
