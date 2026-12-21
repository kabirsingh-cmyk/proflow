# Flow Mastra spike — findings

Proof of concept for Flow, the JobsFlow office agent, on Mastra inside the Next.js app. Branch `cursor/flow-mastra-spike`. Draft only.

## What this spike used

- Mastra storage: local Postgres `postgresql://127.0.0.1:5432/mastra`, schema `mastra`. `MASTRA_DATABASE_URL` refuses any URL that contains the JobsFlow production project ref.
- Throwaway Supabase project `jobsflow-flow-spike` (`scjpirrnxfojwdgbywid`, us-east-1) exists. Its database connection string was not available while this spike was built, so nothing was pointed at it. Vercel env vars were not set.
- JobsFlow org data still comes from the signed-in user’s session against the JobsFlow app project. That is the only place Edwards Commercial HVAC rows live. Mastra storage is local Postgres. Mastra tables were not created on Proflow (`lxoucepyyigltrwvslpx`).
- No migrations. No service-role client. Quotes and POs are drafts only. Ask, Exception desk, and Becca `agent_*` tables were not changed.
- Existing `src/lib/flow/` event-bus files (`bus.ts`, `emitters.ts`, `index.ts`, `log.ts`, `persist.ts`, `types.ts`) were left as they were. The agent lives in new files beside them.
- Live demo signed in as the Edwards Commercial HVAC owner and used a local OpenAI key. Neither secret is in this doc.

## Checks that ran here

| Check | Result |
| --- | --- |
| `npm test` | 346 passed, 0 failed. New files: `src/lib/flow/org-scope.test.ts`, `po-rules.test.ts`, `levels.test.ts`, `stock-match.test.ts`. |
| `tsc --noEmit` | Clean. |
| `next build` | Compiled before the live demo. Later demo fixes were rechecked with `tsc` and `npm test`. |
| Mastra `PostgresStore.init()` on local Postgres | Printed `Storage works`. Thread save/read/delete succeeded. |
| Unauthenticated `/flow-lab` | App proxy redirected to `/login`. |
| Edwards live demo | Stock, draft quote, and PO approval across a `next dev` restart all completed. Details below. |

Mastra created 44 tables in local schema `mastra` on first `init()`, including `mastra_threads`, `mastra_messages`, and `mastra_workflow_snapshot`, plus unused spike domains such as agents, MCP, vault, datasets, and schedules. That init is Mastra’s own storage setup on local Postgres. It is not a JobsFlow migration.

## Live Edwards demo

Signed in on local `next dev`. Org shown: Edwards Commercial HVAC.

1. “do we have a 45/5 capacitor?”  
   Flow replied: “Yes, we have 45/5 capacitors in stock: 22 in the main warehouse, 3 on Van 1 (Priya), and 2 on Van 6 (Casey).” Those quantities match `inventory_balances`. Chat generate took about 4.0 s (`[flow] chat { ms: 3978 }`).

2. “create a quote for RTU filter + belt PM”  
   Immediate reply: “On it — I'll message you when it's ready.” Chat request took 4.3 s. The `after()` job then logged `[flow] quote job { ms: 3196, ok: true }` and posted “Done: Q-1091, $250.13, 3 lines (1 unpriced). Open it? /quotes/quo_fc2143c9e37d4923877523897cdb97f4”. The quote row is status `draft`, title “RTU filter + belt PM”, and was not sent. The quote page shows one unpriced belt line at $0.00.

3. “draft a PO for 3 contactors from Johnstone Supply”  
   Before approval, Edwards still had only PO-1042. The lab showed “Draft PO to Johnstone Supply, 1 line — Approve / Reject”. `next dev` was stopped and started again. Opening `/flow-lab?thread=flow_c770d6f4d9a14838ab8a1e2d1665c29e` restored the same card. Approve created draft PO-1043: Johnstone Supply, `HVAC-CNT-40`, qty 3, status `draft`, `ordered_at` null. It was not marked ordered.

Two bugs showed up only in the live run and were fixed in this branch:

- `check_stock` required the whole phrase to be a substring, so “45/5 capacitor” missed “45/5 µF dual run capacitor”. Matching now requires every query word.
- Quote creation selected `jobs.visit_notes`, which was moved to `job_staff`. The first quote job failed with `column jobs.visit_notes does not exist`.

After approve, the model said the draft PO was still waiting for approval even though PO-1043 already existed. The write was correct. The spoken confirmation was not. Instructions now tell Flow to say the PO number after a saved draft.

## 1. Does the user’s Supabase session work inside Mastra tools so RLS applies?

**Yes, on this local signed-in run.**

- Every Flow API route calls `requireFlowSession()`, which uses `createClient()` from `@/lib/supabase/server` (cookie session) and requires a real owner, admin, or office membership.
- Tools call `createClient()` again and pass `{ orgId, userId, role }` on Mastra `RequestContext`. Tool inputs have no org field. `sessionOrgId()` ignores any org id that appears on model args.
- The stock answer returned Edwards warehouse and van quantities. The quote job wrote Q-1091, and approval wrote PO-1043, both as the signed-in owner. `cookies()` worked inside the Mastra tool path and inside Next.js `after()`.
- Unit tests still mock the Supabase client and assert that a context for org A never queries org B, even when the model args say `org-b`.

Gaps:

- This run used one Edwards owner. A second org was not signed in to prove a cross-org denial live.
- `ai_runs` logging was skipped. `insertAiRun()` in `src/lib/ai/runs.ts` uses the service-role admin client. This spike is not allowed to use that key, and inserting `ai_runs` as the signed-in user was not verified against RLS. Flow chat logs timing with `console.info` only.

## 2. Mastra inside Next.js on Vercel

**Local timings only.** `next build` and `next dev` both start with Mastra imported from the Flow route handlers. The Vercel preview for this branch built, but `MASTRA_DATABASE_URL` and `FLOW_LAB_ENABLED` were not set there, so the hosted lab was not used.

Measured on local `next dev`:

- Stock chat: about 4.0 s of generate time.
- Quote request: 4.3 s to return “On it”.
- Quote `after()` job: 3196 ms, well under the route’s `maxDuration = 60`.

Cold start on Vercel was not measured. A quote job that regularly runs past the function limit should move to the Render worker, with the user’s auth passed in. Chat and approvals need inbound HTTP, so they stay on the Next app.

## 3. Suspend → restart → approve → resume

**Worked with local Postgres storage.**

Mastra 1.91.0 has built-in tool approval. `draft_purchase_order` sets `requireApproval` from the level table (`approve`). `beforeApproval` runs the job/quote rule before the pause. `execute` runs only after approve, and `createDraftPurchaseOrder` refuses to write unless `approved` is true.

Evidence:

- Before Approve, no new PO row existed.
- `mastra.mastra_workflow_snapshot` held the suspended run across `next dev` restarts.
- After restart, `listSuspendedRuns` still returned the pending card for that thread.
- Approve created draft PO-1043. Snapshot count dropped after the finished run.

The lab keeps the thread id in `localStorage` and in `?thread=` so a reload can reopen the card. A fresh browser profile needs that URL.

## 4. Server-side quote creation

Browser save is `workspaceUpsertQuote` in `src/lib/workspace/store.ts` (`"use client"`). The spike duplicates the server-safe pieces in `src/lib/flow/server/quotes.ts`:

- Build a `Quote` object without `emptyQuote()`, because that helper reads `window` settings and calls `nextQuoteNumber()` from the in-memory quote list.
- `quoteToRow` / `quoteStaffToRow` from `src/lib/workspace/mappers.ts`.
- Insert `quotes`, then update the `quote_staff` row the insert trigger creates (same pattern as the change-order route).
- Quote number is `max(number)+1` for the org, with one retry on unique conflict. Two Flow jobs at once can still collide.
- Line names and prices come from `price_book_items` via `loadOrgPriceBookItems`. The model may only return `priceBookItemId` values. Anything else is listed by name at $0.
- Line picking uses `openAiChat` plus `loadOrgPriceBookItems`, not `draftQuoteGbb` / `runAi`. Those helpers persist `ai_runs` through the service-role admin client, which this spike is not allowed to use. The price rule is the same: names and prices always come from the book.
- Visit notes are read from `job_staff`, not from `jobs`.

The live draft Q-1091 used the job’s customer and site ids. The quote page still showed “No property on this quote,” so the site display path needs a separate look. The row itself has `site_id`.

The real build needs a `create_quote` RPC with an advisory lock, like `create_invoice`:

```sql
-- sketch only; not added in this PR
create function public.create_quote(p_quote jsonb) returns quotes
-- auth.uid() office-or-above
-- pg_advisory_xact_lock(hashtextextended('create_quote:' || org_id, 0))
-- number = max(number)+1 for that org
-- insert quotes + quote_staff in one transaction
```

## 5. Mastra itself

Pinned, Apache-2.0 packages only:

- `@mastra/core` `1.91.0`
- `@mastra/pg` `1.41.1`
- `@mastra/memory` `1.45.0`
- `zod` `4.4.3`

No `@mastra/next` catch-all adapter. Flow uses its own signed-in routes so Mastra’s tool HTTP routes are not exposed. No `ee/` imports. No Mastra Gateway key.

Easy:

- `Agent`, `createTool`, `requireApproval`, `beforeApproval`, `generate` / `approveToolCallGenerate` / `declineToolCallGenerate`, `listSuspendedRuns`.
- `PostgresStore` with `schemaName: "mastra"`.
- Memory threads with `resource` = `orgId:userId`, so one user cannot read another user’s thread.
- Suspended PO approval survived a local server restart.

Fought us, or pulled outward:

- Package docs recommend Mastra Gateway (`mastra/openai/...`) for new projects. This spike stays on the existing OpenAI key and `openai/<model>` from `getAiModelForFeature("flow")` (default `gpt-4.1`).
- `@mastra/core` depends on `posthog-node`. That is telemetry surface, not something this spike configured.
- First `init()` created 44 tables, far more than threads, messages, and snapshots. A later hosted spike database should expect the same.
- Direct `tool.execute()` skips approval. The API never calls tools that way. The write helper still checks `approved`.
- After approve, the model can mis-speak the result even when the tool write succeeded.
- Core is dual-licensed: Apache-2.0 except `ee/` directories, which are Mastra Enterprise. This spike does not import those paths.

## 6. What a real Flow foundation still needs

Rough shape, not a calendar estimate:

- Tool registry with per-org Suggest / Approve / Auto in the database. The spike table in `src/lib/flow/levels.ts` is a TODO.
- `create_quote` RPC with an advisory lock, and the same for PO numbers.
- Undo for Auto actions, and a notice after Auto writes.
- Event triggers from the Render worker into the same tool registry, without a second model path.
- Per-user Flow threads in the product nav, with tech access later.
- `ai_runs` writes that do not need the service role, or an RLS policy that lets the signed-in office user insert their own Flow runs.
- Hosted Mastra Postgres on `jobsflow-flow-spike` once the connection string is available, Preview-only on Vercel, then delete that project when the spike ends.
- A Vercel preview run of the same three chats, with cold-start timing.
- A clearer post-approval reply, and a quote page that shows the site already stored on the draft.
