"use client";

import { useSyncExternalStore } from "react";
import { AccessDenied } from "@/components/auth/AccessDenied";
import {
  can,
  type Capability,
  type MembershipRole,
} from "@/lib/permissions";
import {
  getServerWorkspaceState,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";

export function useMembershipRole(): MembershipRole | null {
  return useSyncExternalStore(
    subscribeWorkspace,
    () => getWorkspaceState().membershipRole,
    () => getServerWorkspaceState().membershipRole,
  );
}

export function useCan(capability: Capability): boolean {
  const role = useMembershipRole();
  return can(role, capability);
}

/** Block page content when the current membership lacks a capability. */
export function RoleGate({
  capability,
  children,
  fallback,
}: {
  capability: Capability;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const role = useMembershipRole();
  const workspace = useSyncExternalStore(
    subscribeWorkspace,
    getWorkspaceState,
    getServerWorkspaceState,
  );

  // Wait for boot so we don't flash denied while role is still loading.
  if (workspace.loading && !workspace.ready) {
    return <div className="profile-page settings-page" />;
  }

  if (!can(role, capability)) {
    return (
      fallback ?? <AccessDenied capability={capability} role={role} />
    );
  }

  return <>{children}</>;
}
