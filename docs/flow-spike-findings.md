# Flow Mastra spike — findings

Proof of concept for Flow, the JobsFlow office agent, on Mastra inside the Next.js app. Branch `cursor/flow-mastra-spike`. Draft only.

## What this spike used

- Mastra storage: local Postgres `postgresql://127.0.0.1:5432/mastra`, schema `mastra`. `MASTRA_DATABASE_URL` refuses any URL that contains the JobsFlow production project ref.
- Throwaway Supabase project `jobsflow-flow-spike` (`scjpirrnxfojwdgbywid`, us-east-1) exists. Its database connection string was not available while this spike was built, so nothing was pointed at it. Vercel env vars were not set.
- JobsFlow org data still comes from the signed-in user’s session against the JobsFlow app project. That is the only place Edwards Commercial HVAC rows live. Mastra storage is local Postgres. Mastra tables were not created on Proflow (`lxoucepyyigltrwvslpx`).
- No migrations. No service-role client. Quotes and POs are drafts only. Ask, Exception desk, and Becca `agent_*` tables were not changed.
- Existing `src/lib/flow/` event-bus files (`bus.ts`, `emitters.ts`, `index.ts`, `log.ts`, `persist.ts`, `types.ts`) were left as they were. The agent lives in new files beside them.

## Checks that ran here

| Check | Result |
| --- | --- |
| `npm test` | 343 passed, 0 failed. New files: `src/lib/flow/org-scope.test.ts`, `po-rules.test.ts`, `levels.test.ts`. |
| `tsc --noEmit` | Clean. |
| `next build` | Compiled. Routes `/flow-lab`, `/api/flow/chat`, `/api/flow/threads/[id]`, `/api/flow/approvals/[id]` are in the build. |
| Mastra `PostgresStore.init()` on local Postgres | Printed `Storage works`. Thread save/read/delete succeeded. |
| Unauthenticated `/flow-lab` and `POST /api/flow/chat` | App proxy redirected to `/login`. |
| Edwards Commercial HVAC demo | Not run. This environment has no sign-in password for Greg Edwards, and the Vercel `openai_api_key` is a sensitive value that cannot be read back. |

Mastra created these tables in local schema `mastra` on first `init()` (44 tables), including `mastra_threads`, `mastra_messages`, `mastra_workflow_snapshot`, and also unused spike domains such as agents, MCP, vault, datasets, and schedules. That init is Mastra’s own storage setup on local Postgres. It is not a JobsFlow migration. The browser check of `/flow-lab` landed on `/login?next=%2Fflow-lab` with the Jobsflow sign-in form and no Flow lab chat.

## 1. Does the user’s Supabase session work inside Mastra tools so RLS applies?

**Not proven live.** The code path is built for it:

- Every Flow API route calls `requireFlowSession()`, which uses `createClient()` from `@/lib/supabase/server` (cookie session) and requires a real owner, admin, or office membership.
- Tools call `createClient()` again and pass `{ orgId, userId, role }` on Mastra `RequestContext`. Tool inputs have no org field. `sessionOrgId()` ignores any org id that appears on model args.
- Reads and writes filter `organization_id` with the session org. Unit tests mock the Supabase client and assert that a context for org A never queries org B, even when the model args say `org-b`.

Gaps that still need a signed-in run:

- Confirm `cookies()` still works inside a Mastra tool `execute` and inside Next.js `after()` on this Next 16 app. The Next docs say Route Handlers can call `cookies()` inside `after()`. That was not exercised with a real session here.
- RLS is the backstop. The spike still adds an explicit org filter. A live Edwards query should confirm both.
- `ai_runs` logging was skipped. `insertAiRun()` in `src/lib/ai/runs.ts` uses the service-role admin client. This spike is not allowed to use that key, and inserting `ai_runs` as the signed-in user was not verified against RLS. Flow chat currently logs timing with `console.info` only.

## 2. Mastra inside Next.js on Vercel

**Local only.** `next build` and `next dev` both start with Mastra imported from the Flow route handlers. No Vercel preview was deployed, and `MASTRA_DATABASE_URL` was not set on Vercel.

What the code does for the quote job:

- `create_quote` only finds the job and stores a pending quote on the request context.
- The chat route replies, then `after()` from `next/server` builds the draft with the user session and appends the “Done: Q-…” message to the same thread.
- The chat route sets `maxDuration = 60`.

Not measured: cold start, quote-job duration, or whether Vercel’s function limit cuts off `after()`. Those timings need a signed-in preview with an OpenAI key.

Would any part need the Render worker? Chat and approvals need inbound HTTP, so they stay on Vercel. A quote job that regularly runs past the function limit should move to the worker, with the user’s auth passed in. This spike did not hit that limit because the job never ran.

## 3. Suspend → restart → approve → resume

**Storage is ready. The approval loop was not demoed.**

Mastra 1.91.0 has built-in tool approval. `draft_purchase_order` sets `requireApproval` from the level table (`approve`). `beforeApproval` runs the job/quote rule before the pause, so a job with no accepted quote is refused without writing. `execute` runs only after approve, and `createDraftPurchaseOrder` refuses to write unless `approved` is true. Reject uses `declineToolCallGenerate` and writes nothing.

Pending runs are rediscovered with `agent.listSuspendedRuns({ threadId, resourceId })`, which the docs say survives a restart when storage is persistent. Local init created `mastra.mastra_workflow_snapshot`, which is where Mastra says snapshots live. The lab UI polls the thread every 4 seconds and shows an approval card.

Not done: stop `next dev`, start it again, approve, and confirm the draft PO. That needs a signed-in Edwards session and a model call.

## 4. Server-side quote creation

Browser save is `workspaceUpsertQuote` in `src/lib/workspace/store.ts` (`"use client"`). The spike duplicates the server-safe pieces in `src/lib/flow/server/quotes.ts`:

- Build a `Quote` object without `emptyQuote()`, because that helper reads `window` settings and calls `nextQuoteNumber()` from the in-memory quote list.
- `quoteToRow` / `quoteStaffToRow` from `src/lib/workspace/mappers.ts`.
- Insert `quotes`, then update the `quote_staff` row the insert trigger creates (same pattern as the change-order route).
- Quote number is `max(number)+1` for the org, with one retry on unique conflict. Two Flow jobs at once can still collide.
- Line names and prices come from `price_book_items` via `loadOrgPriceBookItems`. The model may only return `priceBookItemId` values. Anything else is listed by name at $0.
- Line picking uses `openAiChat` plus `loadOrgPriceBookItems`, not `draftQuoteGbb` / `runAi`. Those helpers persist `ai_runs` through the service-role admin client, which this spike is not allowed to use. The price rule is the same: names and prices always come from the book.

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

Fought us, or pulled outward:

- Package docs recommend Mastra Gateway (`mastra/openai/...`) for new projects. This spike stays on the existing OpenAI key and `openai/<model>` from `getAiModelForFeature("flow")` (default `gpt-4.1`).
- `@mastra/core` depends on `posthog-node`. That is telemetry surface, not something this spike configured.
- First `init()` created 44 tables, far more than threads, messages, and snapshots. A later hosted spike database should expect the same.
- Direct `tool.execute()` skips approval. The API never calls tools that way. The write helper still checks `approved`.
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
- Live Edwards demo: stock question, quote job, and PO approval across a dev-server restart.

## Demo gap

Could not sign in as Edwards Commercial HVAC from this environment, and could not read the OpenAI key. The three scripted chats were not run:

1. “do we have a 45/5 capacitor?”
2. “create a quote for \<job\>”
3. “draft a PO for 3 contactors” → approval card → restart → Approve

Code, unit tests, typecheck, production build, and local Mastra storage init are done. The live session, RLS, `after()` quote job, and suspend/restart approval remain unproven until someone signs in with the OpenAI key present.
