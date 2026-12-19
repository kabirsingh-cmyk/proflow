import type { SupabaseClient } from "@supabase/supabase-js";
import { QuickBooksAuthError } from "@/lib/quickbooks/api";
import { orgIdKey } from "@/lib/quickbooks/connection";
import { pushPendingPayments } from "@/lib/quickbooks/payment-push";
import { pushPendingInvoices } from "@/lib/quickbooks/push";
import { pushPendingCreditMemos } from "@/lib/quickbooks/credit-memo-push";
import { runQuickBooksSync } from "@/lib/quickbooks/run-sync";

/**
 * One org's server-side QuickBooks sync (push waiting invoices, then
 * waiting payments, then pull),
 * one at a time per org. Called by the 15-minute cron and by QuickBooks
 * webhooks, which can arrive in bursts.
 *
 * quickbooks_connections.sync_started_at is the lock (a lease, so a crashed
 * run frees it); sync_requested_at is "something changed, sync again". A
 * caller that finds the lock taken only leaves the request: the running sync
 * sees it when it finishes and goes round again.
 */

/** A lock older than this belongs to a run that died. */
const LOCK_TTL_MS = 5 * 60 * 1000;
/** Rounds per call, so a stream of webhooks can't keep one call running. */
const MAX_ROUNDS = 5;

export type OrgSyncResult = Record<string, unknown> & { orgId: string; ok: boolean };

/** Mark that the org needs a sync (a webhook arrived). */
export async function requestOrgSync(sb: SupabaseClient, orgId: string): Promise<void> {
  await sb
    .from("quickbooks_connections")
    .update({ sync_requested_at: new Date().toISOString() })
    .eq("organization_id", orgId);
}

export async function syncOrgQuickBooks(sb: SupabaseClient, orgId: string): Promise<OrgSyncResult> {
  const started = Date.now();
  const stale = new Date(Date.now() - LOCK_TTL_MS).toISOString();
  const { data: locked, error: lockError } = await sb
    .from("quickbooks_connections")
    .update({ sync_started_at: new Date().toISOString() })
    .eq("organization_id", orgId)
    .or(`sync_started_at.is.null,sync_started_at.lt.${stale}`)
    .select("organization_id")
    .maybeSingle();
  if (lockError) return { orgId, ok: false, code: "lock_failed", error: lockError.message };
  if (!locked) return { orgId, ok: true, skipped: "already_syncing" };

  let held = true;
  let rounds = 0;
  let pushed = 0;
  let failed = 0;
  let paymentsPushed = 0;
  let paymentsFailed = 0;
  let paymentsDeleted = 0;
  let imported: unknown = null;
  try {
    for (;;) {
      rounds += 1;
      const roundStart = new Date().toISOString();
      // Invoices edited since they went to QuickBooks (or whose push was cut
      // off) go first, so the pull below sees the current links.
      const pushes = await pushPendingInvoices(sb, orgId);
      pushed += pushes.pushed;
      failed += pushes.failed;
      const creditPushes = await pushPendingCreditMemos(sb, orgId);
      pushed += creditPushes.pushed;
      failed += creditPushes.failed;
      // Then payments recorded or changed in JobsFlow, once their invoice is
      // there. Inside the lock and before the pull, so the pull never sees a
      // payment half-pushed (and imports it a second time).
      const payments = await pushPendingPayments(sb, orgId);
      paymentsPushed += payments.pushed;
      paymentsFailed += payments.failed;
      paymentsDeleted += payments.deleted;
      const run = await runQuickBooksSync({
        kind: "org",
        orgId,
        userId: null,
        sb,
        idKey: orgIdKey(orgId),
      });
      if (!run) return { orgId, ok: false, error: "not_connected" };
      imported = run.imported;

      // Unlock unless a change was reported after this round began.
      const { data: released } = await sb
        .from("quickbooks_connections")
        .update({ sync_started_at: null })
        .eq("organization_id", orgId)
        .or(`sync_requested_at.is.null,sync_requested_at.lte.${roundStart}`)
        .select("organization_id")
        .maybeSingle();
      if (released) {
        held = false;
        break;
      }
      if (rounds >= MAX_ROUNDS) break;
    }
    return {
      orgId,
      ok: true,
      ms: Date.now() - started,
      rounds,
      pushes: { pushed, failed },
      payments: { pushed: paymentsPushed, failed: paymentsFailed, deleted: paymentsDeleted },
      imported,
    };
  } catch (err) {
    return {
      orgId,
      ok: false,
      ms: Date.now() - started,
      code: err instanceof QuickBooksAuthError ? "reauth_required" : "sync_failed",
      error: err instanceof Error ? err.message : "Sync failed",
    };
  } finally {
    // Still ours here = an error, or MAX_ROUNDS with requests waiting (the
    // next webhook or cron picks those up).
    if (held) {
      await sb
        .from("quickbooks_connections")
        .update({ sync_started_at: null })
        .eq("organization_id", orgId);
    }
  }
}
