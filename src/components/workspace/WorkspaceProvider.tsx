"use client";

import { useEffect } from "react";
import {
  ensureWorkspace,
  getWorkspaceState,
  subscribeWorkspace,
} from "@/lib/workspace/store";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** Boots Supabase org + domain cache once the shell mounts. */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    void ensureWorkspace();
    return subscribeWorkspace(() => {
      // Keep provider mounted; domain hooks already subscribe.
      void getWorkspaceState();
    });
  }, []);

  return children;
}
