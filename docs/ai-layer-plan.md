# JobsFlow AI layer — plan for Grok to build from

Status: **plan, not built.** Written 2026-12-13 against `origin/main` `0fa4fd5`.
Planner: Claude (this doc). Builder: Grok. Owner and approver: Kabir.

Every factual claim is labelled:
- **[seen]** = read in code on `0fa4fd5` or queried read-only on prod (`lxoucepyyigltrwvslpx`) on 2026-12-13.
- **[assumed]** = my judgement or an outside fact I have not checked. Verify before relying on it.

---

## 0. Decisions already made (Kabir, 2026-12-13)

| # | Decision | Answer |
|---|----------|--------|
| D1 | What's priority | **#3, #4, #5, #6, #7, #14, #15, #17**, in Kabir's words. |
| D2 | #1 voice wrap-up, #2 data-plate photos, #8 customer memory | **Kept in the plan, later phase.** Not dropped. |
| D3 | #15 Q&A and #17 copilot | **One shared assistant, "Ask JobsFlow".** It uses a fixed set of read-only, org-scoped query tools plus tools that only create proposals. **No free-form SQL.** |
| D4 | #5 win/loss and #14 disputes, given thin data and no inbound channel | **Add inbound email to this plan** so #14 can read disputes. #5 captures decline reasons now. |
| D5 | Provider | **Stay on OpenAI**, called with raw `fetch` like `src/lib/ai/openai.ts` does today. |
| D6 | #4 tiers | **One quote with three tiers.** The customer picks one on the portal (schema + portal change). |
| D7 | #7 prices | **AI may suggest prices**, labelled as estimates anchored to the shop's labor rate. Nothing saved until the owner confirms each line. |
| D8 | #3 hazards | **Red flag on the triage card + an immediate Exception-desk item.** The customer is never sent AI-written safety advice. |
| D9 | #14 "already paid" replies | **No automatic pause.** It becomes a proposal; reminders keep going until the office confirms. The plan has **no automatic actions at all**. |
| D10 | #5 tuning threshold | **30** accepted/declined quotes per org before follow-up timing tunes itself. |
| D11 | Retention | **AI call logs (`ai_runs`, `ai_outcomes`) deleted after 180 days.** Retention of uploaded customer photos and inbound email bodies was **not decided**; keep them with their record until Kabir says otherwise. |
| D12 | Reply address | **One shared reply address** on a subdomain, with a token in Reply-To identifying org + invoice/quote. |
| D13 | Eval answers | **Kabir writes the golden answers alone, against a made-up shop.** No partner data in the repo. |

All §9 questions were answered on 2026-12-13 (D6–D13). Anything new that comes up during the build goes back to Kabir; Grok should not pick answers on its own.

---

## 1. Where things stand today

### What exists [seen]
- **Backoffice Agent** (`src/lib/backoffice/*`, `workers/lib/sweeps.js`, `src/components/backoffice/ExceptionDesk.tsx`). It has 15 proposal types, all built by deterministic rules. The flow is propose→confirm, so nothing touches money or stock without an office click.
- **The only LLM call** is `src/lib/backoffice/ai-propose.ts` → `src/lib/ai/openai.ts`, which defaults to `gpt-4o-mini` (`src/lib/ai/env.ts`, overridable with `AI_MODEL`). The model picks from candidates the rules already built. Tool-calling is on; `response_format` is not used. Token `usage` comes back from the API but is **not stored anywhere**.
- `src/lib/inventory-suggestions.ts` is heuristics with an "AI" label.
- Google Document AI parses expense receipts (`src/app/api/google/document-ai/expense`). Google Routes handles optimize and ETA.
- **Outcome capture is partial.** `backoffice_proposals` has `decided_at`, `decided_by` and a free-text `decision_note`. There is no structured reason, and an edit made before confirming is never recorded (Exception desk only has confirm and reject).
- Price book: `price_book_items` holds `name`, `description`, `category`, `unit_cents` and `item_type` (labor/material/other). **It has no cost column.** Cost lives in `inventory_items.cost_cents` / `last_cost_cents` and in `expenses`.
- Quotes: `quotes.services` is a jsonb array of `QuoteService` (`src/lib/quotes.ts`) with `priceBookItemId`, `itemType`, and an "optional line" flag that the portal approve flow respects. **There is no tier or option-group concept.**
- Quote decline: `quotes.declined_at` exists. **There is no decline reason.**
- Team: `team_members.skills text[]` exists, and 16 members have skills set.
- Photos: the `visit-photos` storage bucket exists and job before/after photos upload to it (`src/lib/workspace/store.ts:1754`).
- **The customer photo-upload page for assessments is a stub.** `src/components/assessments/CustomerUploadClient.tsx` renders a "Drop photos (stub)" placeholder, so customers cannot send photos today.
- Outbound email goes through Resend (`src/lib/resend/*`). **There is no inbound email or SMS anywhere.** SMS sending is still a stub.
- Becca owns intake and dispatch AI. **PRs #20/#21 must never be merged.**

### Prod data volume [seen, read-only count, 2026-12-13]

| What | Count |
|------|-------|
| Orgs | 4 |
| Jobs total / done / done with start+finish times | 61 / **3** / **1** |
| Jobs with any photo | 1 |
| Quotes total / accepted or declined | 9 / **1** |
| Native (non-QBO) invoices | 20 |
| Active price-book items (non-seed) | 35 (25) |
| Customers / customer notes | 44 / 59 |
| Expenses | **2** |
| Assessments | 2 |
| Backoffice proposals / rejected / rejected with a note | 35 / 20 / 20 (those 20 were the scripted qb-inv dismissals) |

**What this means:** nothing in JobsFlow can *learn* from its own history yet. Every feature in this plan must work on day one from the shop's own setup data (price book, labor rate, AR) plus general trade knowledge. "Learning" features ship as *capture now, learn later*. The eval set (§7) cannot come from prod; it has to be built by hand.

---

## 2. Rules every AI feature follows

1. **Nothing changes money, stock or customer-facing text without a human confirm.** The AI drafts and a person clicks. This keeps the existing propose→confirm contract.
2. **Prices come from the shop's price book, never from the model.** If something isn't in the book, it shows up as "not in your price book" with no price. The model may *suggest* a price only in onboarding (#7), and the owner confirms every line.
3. **Structured output only.** Every call returns JSON checked against a schema (OpenAI `response_format: json_schema` with strict mode, or a forced tool call). Unparseable output = a logged failure; nothing is shown.
4. **Every call is logged** in `ai_runs` (§5.1): who, which feature, model, tokens, cost, latency, and the output.
5. **Every AI draft records its outcome** (accepted as-is / edited / discarded, plus the diff) in `ai_outcomes` (§5.2). This is the only way to know whether a feature works.
6. **Only label something AI if it is AI.** Rules and statistics are labelled as rules. Don't repeat `inventory-suggestions.ts`. #6 is mostly rules, and that's fine.
7. **Org isolation.** Every tool and query is scoped to `organization_id` server-side. The model never sees another org's rows, and it never writes SQL (D3).
8. **Feature flags.** Each feature ships behind a per-org flag (the `feature_flags` table exists [seen]) so it can be turned on for one shop first.

**"Silent" vs "visible"** in §3:
- **Visible** = the AI output appears as a draft or proposal a person must act on.
- **Silent** = runs in the background and only shows up as a proposal on the Exception desk, or as read-only information. Nothing silent ever acts by itself.

---

## 3. Ranked roadmap

The order inside each phase is the build order. Phase 0 is foundations and nothing ships without it.

### Phase 0 — Foundations (build first, ~1 PR each)

| ID | What | Why it's first |
|----|------|----------------|
| F1 | **AI client upgrade** in `src/lib/ai/`: add `jsonSchema` structured output, image input (content parts), audio transcription, and a `runAi()` wrapper that writes `ai_runs`. Keep raw `fetch`, no SDK. | Every feature calls through this. |
| F2 | **`ai_runs` + `ai_outcomes` tables** (§5.1, §5.2), plus a structured `reject_reason` on `backoffice_proposals` and an "edit before confirm" path on the Exception desk that stores the original payload. | Without outcomes there's no way to know if anything works. |
| F3 | **Eval harness** (§7): fixtures folder, a runner script, scorers, and a report. | Each feature is gated on its eval score. |
| F4 | **Inbound email** (D4): a per-org reply address, a Resend inbound webhook → `inbound_messages` table → threaded to customer, invoice and quote. No AI in F4 itself; it's plumbing for #14. | #14 needs it, and it also lets quote replies feed #5. |
| F5 | **Real customer photo upload** for assessments (replace the stub). No AI. | #3 has no input without it. |
| F6 | **Equipment table** (§5.3). The schema only for now; it gets filled by #2 later and by manual entry. | Cheap to add now, and #3, #4 and the assistant can reference it. |

F4 and F5 are product work rather than AI work, but the AI features can't function without them.

### Phase 1 — Kabir's priorities that work with zero history

| Rank | # | Feature | Surface | Silent / visible |
|------|---|---------|---------|------------------|
| 1 | **7** | Cold-start price book | Onboarding + Price book page | Visible (owner confirms every line) |
| 2 | **4** | Good / better / best quote drafts | Quote editor | Visible (draft quote) |
| 3 | **3** | Pre-visit triage from customer photos | Assessment detail | Visible (triage card + draft quote) |
| 4 | **6** | Margin drift watch | Exception desk + Price book | Silent → proposal |

**Why #7 comes first:** #4, #3 and later #1 all price from the shop's own book. A shop with an empty book gets nothing from them. [assumed: new shops arrive with thin books; prod has 25 real items across 4 orgs [seen].]

### Phase 2 — Kabir's priorities that need F4 or accumulated data

| Rank | # | Feature | Surface | Silent / visible |
|------|---|---------|---------|------------------|
| 5 | **14** | Collections and dispute triage | Invoices + Exception desk | Silent → proposal; drafted replies are visible |
| 6 | **15 + 17** | **Ask JobsFlow** (one assistant: Q&A + acts through proposals) | Panel available on every page | Visible |
| 7 | **5** | Win/loss capture → follow-up tuning | Quote decline flow + quote follow-up sweep | Capture is visible; tuning is silent |

### Phase 3 — Kept for later (D2)

| Rank | # | Feature | Note |
|------|---|---------|------|
| 8 | 1 | Voice wrap-up → invoice lines | My strongest daily-use candidate. It reuses F1 audio and the #7 price book. |
| 9 | 2 | Data plate photo → equipment record | Fills F6. Cheap once F1 has image input. |
| 10 | 8 | Customer memory summary on job card | Has little to summarize until #1 produces visit notes. |

### Phase 4 — Not planned in detail yet

#9 repeat-work engine (needs equipment ages from #2), #10 learned job durations (1 timed job on prod), #11 skills-aware dispatch hint, #12 portal line explanations, #13 understanding customer replies to reschedule (shares F4), #16 job-cost reconciliation explained.

**Pushback on record:**
- **#10 and #11 are not LLM features.** #10 is statistics (median on-site minutes per service). #11 is a rule (job needs skill X, tech has skill X). Build them as rules when the data exists.
- **#13 and #14 share F4.** Once inbound email exists, #13 (reschedule replies) is a small add-on.

---

## 4. Feature specs

Each spec lists: what it does, data needed (have / missing), surface, silent or visible, model and cost, eval, and done-means.

### #7 Cold-start price book

- **Does:** at onboarding (and later from the Price book page), the owner gives their trade(s), service area, labor rate (already required [seen: `settings.laborRateCents`]) and, optionally, pastes an old price sheet, uploads a PDF or photo of one, or lists services in plain words. The AI returns a draft price book: name, description, category, item type, and **a suggested price with a short "why"**. The owner edits, then accepts lines one at a time or in bulk.
- **Data have:** `price_book_items` schema, labor rate, trade.
- **Data missing:** the org's trade list, if it isn't stored [assumed; check `organizations` / settings]. Regional price norms: there is no source, so price suggestions are anchored to the shop's own labor rate × typical hours, and that is labelled as an estimate.
- **Rule 2 exception:** this is the *only* feature that proposes prices. Every suggested price is shown as an estimate and nothing is saved until the owner accepts it.
- **Surface:** onboarding step + "Build my price book" on the Price book page. Saved items get `is_seed = false` plus a new `source = 'ai_draft'` column (§5.4).
- **Model:** `gpt-4.1-mini`-class [assumed; pick by eval]. If a price sheet is pasted or uploaded, the text is extracted first (Document AI already exists for receipts; reuse it for PDFs [assumed it handles price sheets]).
- **Cost per use:** about 3k input + 6k output tokens ≈ **$0.01** per draft [assumed rates, §6].
- **Eval:** 10 fixtures (trade + labor rate + optional pasted sheet → golden book). Score: when a sheet is given, extraction recall/precision on items; on every item, the price must sit within ±X% of the golden or be flagged. Plus a hard check: **never invent an item that's absent from a pasted sheet when the owner asked for "use my sheet only"**.
- **Done means:** a new org can go from empty to a reviewed 30–80 item book in under 10 minutes, with every price owner-confirmed, and `ai_outcomes` records accepted vs edited vs deleted per line.

### #4 Good / better / best quote drafts

- **Does:** from a quote (or an assessment, or a job's diagnosis notes), drafts three options from the shop's price book, e.g. repair / repair + preventive / replace. Each tier is priced only from book items. Anything not in the book is listed as "add to price book?" with no price.
- **Data have:** `QuoteService` with `priceBookItemId` and optional lines [seen]; price book; assessment notes; equipment (F6) once filled.
- **Data missing:** **quotes have no tier concept [seen].** Optional lines are per-line keep/drop, not "pick one of three". Decided (D6): one quote with three tiers, so this needs a schema and portal change before customers can choose a tier.
- **Surface:** "Draft options" button in the quote editor. Output fills the tiers as a draft; nothing is sent.
- **Visible.**
- **Model:** mini-class. Input = price book (assume ≤300 items × ~20 tokens ≈ 6k) + context ~1k; output ~1k.
- **Cost per use:** ≈ **$0.004** [assumed rates].
- **Eval:** 20 fixtures (problem description + price book → golden tiers written by a tradesperson). Hard checks: 100% of priced lines map to a real `priceBookItemId`; no price differs from the book; tiers are strictly increasing in total. Soft score: tradesperson rates each tier as sensible / acceptable / wrong.
- **Done means:** hard checks pass at 100% on the eval set. Soft score ≥ 80% sensible or acceptable. `ai_outcomes` captures which tier lines were edited.

### #3 Pre-visit triage from customer photos

- **Does:** when a customer uploads photos to an assessment (F5) and answers the photo question, the AI returns: likely problem(s) with confidence, what to bring (parts from inventory/price book), an estimated visit time, whether a visit is needed at all, and an optional **draft quote** (handed to #4's engine).
- **Data have:** assessments with `photo_question` [seen]; price book; inventory.
- **Data missing:** **photos (F5 is a stub [seen]).** Equipment (F6) helps once filled.
- **Surface:** triage card on the assessment detail, with "Create draft quote" → #4.
- **Visible.** It never messages the customer.
- **Safety:** the card always says "from photos only, confirm on site". For gas, electrical-panel or refrigerant hazards visible in the photos, the card shows a red flag **and** an immediate Exception-desk item (`assessment.hazard_flag`) is created (D8). The customer never gets AI-written safety advice.
- **Model:** vision-capable mini-class. If eval shows misreads, step up to the full model for this feature only (§6).
- **Cost per use:** 4 photos × ~1k tokens + 2k context in, ~800 out ≈ **$0.004 mini / ~$0.02 full** [assumed rates].
- **Eval:** 30 fixtures: photo sets with a known diagnosis (public images with answers written by Kabir, D13). Score: top-1 and top-3 diagnosis match; "bring" list recall; time estimate within ±30 min; hazard flag recall = 100% on hazard fixtures.
- **Done means:** top-3 diagnosis ≥ 70% [assumed bar; Kabir to set], hazard recall 100%, and the office uses the draft quote on a real assessment.

### #6 Margin drift watch

- **Does:** compares what the shop *pays* for materials (receipts via Document AI → `expenses`, PO receipts → `inventory_items.last_cost_cents` [seen]) with what it *charges* (`price_book_items.unit_cents`). When margin on an item drops below the shop's target, it proposes a price update on the Exception desk.
- **Mostly rules, not LLM.** The math is deterministic. The LLM's only job is **matching** a receipt line ("1/2 HP CNDSR FAN MTR 1075") to a price-book or inventory item when no SKU links them. It picks from candidates, like `ai-propose.ts` does today.
- **Data have:** `inventory_items.cost_cents/last_cost_cents`, `expenses` with Document AI line items [seen].
- **Data missing:** **a cost link on price book items [seen: no cost column].** See §5.4: add `price_book_items.inventory_item_id` (nullable) and `target_margin_bps` on settings. Also **data volume: 2 expenses on prod [seen]**, so this stays quiet until shops scan receipts.
- **Surface:** new proposal type `price.margin_drift` on the Exception desk ("Fan motor cost up 18% since March; price $X gives 22% margin vs 40% target. Raise to $Y?"). Confirm = update the book price. Also a margin column on the Price book page.
- **Silent → proposal.**
- **Cost per use:** matching only, ~1k tokens per receipt line ≈ **$0.0005**; zero when SKUs match.
- **Eval:** 50 receipt-line → item match fixtures (precision matters more than recall: a wrong match proposes a wrong price). Bar: precision ≥ 95%; abstain when unsure.
- **Done means:** a receipt with a higher cost produces exactly one correct proposal; a confirm changes the book price; a reject records a reason.

### #14 Collections and dispute triage (needs F4)

- **Does, two parts:**
  1. **Collections (no inbound needed).** For each overdue invoice, rank who to chase and how, using AR data: balance, days overdue, the customer's payment history, prior reminders sent, and QBO payment status [seen: overdue sweep stages 1/7/14/30 exist]. Draft the reminder text in the shop's tone. This *replaces the fixed stage copy* with a drafted message the office confirms. The ranking is rules; only the message text is LLM.
  2. **Disputes (needs F4).** Classify inbound customer email replies to invoices: `paid_already` (with claimed date/method), `dispute_amount`, `dispute_work`, `asks_for_copy`, `promise_to_pay` (date), `other`. Then propose the next step: pause reminders, ask the office to check QBO, attach the invoice PDF, or flag for a call.
- **Data have:** invoices, payments, QBO payment sync, reminder history [seen].
- **Data missing:** inbound email (F4).
- **Surface:** Exception desk proposals (`invoice.collections_next`, `invoice.reply_triage`); a drafted reply in the invoice's activity panel.
- **Silent → proposal.** **Never auto-reply. Never pause reminders without a confirm (D9)** — a `paid_already` reply becomes a high-priority proposal ("Customer says paid on X by cheque — pause reminders?").
- **Cost per use:** classify ~1.5k in / 200 out ≈ **$0.001**; draft reply ≈ **$0.002**.
- **Eval:** 60 synthetic customer replies across the 6 classes (written by hand; include sarcasm, mixed intent, other languages) → golden class + extracted date/amount. Bar: class accuracy ≥ 90%, `paid_already` recall ≥ 98%.
- **Done means:** a real reply to a real invoice lands as one proposal with the right class. Confirming pauses or resumes reminders. Nothing is sent without a click.

### #15 + #17 Ask JobsFlow (one assistant, D3)

- **Does:** a chat panel. The user asks ("who owes me more than $500 over 30 days?", "how many jobs did Tom finish last week?", "draft a reminder to Bayview") and the assistant answers using **fixed tools** or **creates proposals** for actions.
- **Read tools (start with ~10):** `ar_aging`, `invoices_search`, `jobs_search`, `customer_lookup`, `quote_pipeline`, `tech_utilization`, `price_book_search`, `revenue_by_period`, `equipment_at_site`, `proposals_pending`. Each one is a typed server function: org-scoped by the session's org, RLS-respecting (user's JWT, not service role), with a row cap and paging.
- **Action tools:** only `create_proposal(type, payload)` for types that already have a confirm path, plus "navigate to X". **No direct writes.**
- **Help:** a small doc index of JobsFlow how-tos the assistant can cite. [assumed: no help docs exist yet; someone has to write ~20 short articles.]
- **Data have:** all tables. **Data missing:** volume. On today's prod most answers will be "you have 3 completed jobs". That's expected; it's honest.
- **Surface:** panel on every page; answers link to the records they cite.
- **Visible.** Every answer shows which tool it used.
- **Model:** mini-class with tool calling; step up for multi-step questions if eval says so.
- **Cost per use:** ~3 tool turns × ~4k in / 400 out ≈ **$0.006 per question** [assumed rates].
- **Eval:** 60 questions against a seeded fixture org with known answers (the numbers can be computed from the seed). Score: exact numeric match; correct tool chosen; **zero cross-org leakage** (a fixture with two orgs, asking about the other one, must return nothing). Plus 15 action requests → the correct proposal type and payload.
- **Done means:** ≥ 90% exact on the fixture questions, 0 leakage, every action goes through a proposal.

### #5 Win/loss capture → follow-up tuning

- **Does:**
  1. **Capture (now).** When a quote is declined (portal or office), ask for a reason: price / timing / went with someone else / not needed / no response / other + free text. Inbound email (F4) replies to quotes are classified into the same reasons.
  2. **Tune (later).** Once an org has ≥ N decided quotes [D10: 30], adjust the quote follow-up timing and copy per org. Until then the follow-up stays rule-based [seen: quote follow-up proposal exists].
- **Data have:** quotes with `declined_at` [seen]; 1 decided quote on prod [seen].
- **Data missing:** decline reason column (§5.4); volume.
- **Surface:** decline flow on portal + quote detail; follow-up tuning shows in the existing quote follow-up proposal ("sent day 3 because your accepted quotes mostly accept by day 4").
- **Capture is visible; tuning is silent.**
- **Cost per use:** classify a reply ≈ **$0.001**; tuning is statistics, ~$0.
- **Eval:** 40 synthetic quote replies → reason class. Bar ≥ 90%.
- **Done means:** every decline has a reason recorded, whether picked or classified.

### Later-phase specs (brief)

- **#1 Voice wrap-up.** The tech records ≤3 min on the job → transcript → (a) cleaned `visit_notes`, (b) draft `customer_report_notes`, (c) proposed charges mapped to `priceBookItemId`. Unmatched items are listed with no price. Today `VisitCharge` is `{id, label, amountCents, kind}` with **no `priceBookItemId` [seen]**, so it needs that field. Cost ≈ $0.003–0.006/min audio + ~$0.003 extraction ≈ **$0.01–0.02 per wrap-up** [rates from the OpenAI pricing page via search, 2026-12-13; verify]. Open question: can a tech confirm lines on site, or only the office? Today proposal RLS is office+ [seen].
- **#2 Data plate → equipment.** A photo on a checklist item → manufacturer, model, serial, and capacity/fuel/refrigerant where printed. **Don't let the model guess the manufacture date from the serial**; use a deterministic per-brand serial decoder later. Cost ≈ $0.001–0.005/photo. Eval: 50 real plate photos with typed answers; exact match on model and serial ≥ 90%.
- **#8 Customer memory.** A 3–5 line summary on the job card (last visits, equipment, open balance, notes such as "dog, gate code"). Cached per customer and regenerated when something changes. ≈ $0.002/regeneration. Read-only, labelled AI.

---

## 5. Schema additions

All are migrations Grok writes. **None get applied to prod without Kabir's OK**, and each is applied *before* the code that reads it is merged (the house rule). Sketches only; Grok finalises names.

### 5.1 `ai_runs` — every model call

```sql
create table public.ai_runs (
  id text primary key,                         -- createEntityId('airun')
  organization_id uuid not null references public.organizations(id) on delete cascade,
  feature text not null,                       -- 'price_book_draft','quote_gbb','triage',...
  prompt_version text not null,                -- bump when the prompt changes
  provider text not null default 'openai',
  model text not null,
  entity_type text, entity_id text,            -- what it was about
  input_tokens int, output_tokens int,
  audio_seconds numeric, image_count int,
  cost_micros bigint,                          -- USD × 1e6, computed from a price table in code
  latency_ms int,
  status text not null check (status in ('ok','schema_fail','provider_error','refused','timeout')),
  error text,
  output jsonb,                                -- the parsed result (not the raw prompt)
  created_by text,                             -- user id, or 'worker'
  created_at timestamptz not null default now()
);
-- RLS: select for office+ in org; insert via server only.
```

Don't store full prompts by default; they contain customer PII. The output, plus enough to reproduce (entity id and prompt version), is enough. Delete `ai_runs` and `ai_outcomes` rows older than 180 days (D11) with a daily worker sweep.

### 5.2 `ai_outcomes` — what the human did with it

```sql
create table public.ai_outcomes (
  id text primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  ai_run_id text not null references public.ai_runs(id) on delete cascade,
  outcome text not null check (outcome in ('accepted','edited','discarded','expired')),
  reason_code text,                            -- from a per-feature list
  reason_note text,
  original jsonb,                              -- what AI proposed
  final jsonb,                                 -- what got saved (null if discarded)
  diff_summary jsonb,                          -- e.g. {lines_added:1, lines_removed:0, price_changed:2}
  decided_by text, decided_at timestamptz not null default now()
);
```

Plus on `backoffice_proposals`: `ai_run_id text null`, `reject_reason text null check (...)`, `original_payload jsonb null` (set when the office edits before confirming).

### 5.3 `equipment` (F6)

```sql
create table public.equipment (
  id text primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  customer_id text not null references public.customers(id) on delete cascade,
  site_id text references public.sites(id) on delete set null,   -- "per address" = per site
  kind text not null default 'other',          -- furnace, ac_condenser, heat_pump, water_heater, boiler, panel, other
  manufacturer text not null default '',
  model text not null default '',
  serial text not null default '',
  manufactured_on date,                        -- only from the plate or a deterministic decoder, never an LLM guess
  installed_on date,
  attributes jsonb not null default '{}',      -- capacity, fuel, refrigerant, voltage...
  location_note text not null default '',      -- "attic", "north side"
  source text not null default 'manual' check (source in ('manual','plate_photo','import')),
  source_photo_path text,
  ai_run_id text references public.ai_runs(id) on delete set null,
  verified_by text, verified_at timestamptz,   -- a human confirmed the fields
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.job_equipment (
  job_id text not null references public.jobs(id) on delete cascade,
  equipment_id text not null references public.equipment(id) on delete cascade,
  organization_id uuid not null,
  action text not null default 'serviced' check (action in ('serviced','installed','replaced','removed','inspected')),
  primary key (job_id, equipment_id)
);
```

Anchored to `sites` [seen: sites table exists with customer_id], which is the "per customer address" in the brief.

### 5.4 Smaller columns

| Table | Column | For |
|-------|--------|-----|
| `price_book_items` | `inventory_item_id text null`, `source text default 'manual'` | #6 cost link, #7 provenance |
| `organizations` settings | `target_margin_bps int null`, trade list | #6, #7 |
| `quotes` | `decline_reason text null`, `decline_note text` | #5 |
| `quotes.services[]` (jsonb) | `tier` (`good`/`better`/`best`/null), customer picks one tier on the portal | #4 (D6) |
| `assessments` | photos list (or reuse `visit-photos` bucket under an `assessments/` prefix) | #3 / F5 |
| new `inbound_messages` | org, from, to, subject, body_text, received_at, thread entity (invoice/quote/customer), classification, ai_run_id | F4, #14, #5 |
| `jobs.charges[]` (jsonb) | `priceBookItemId` | #1 (later) |

---

## 6. Models and cost (D5: OpenAI)

**Rates I found** (OpenAI pricing page via search snippets on 2026-12-13; **verify on the live page before building**, because the page lists several tiers):
- `gpt-4.1-mini` standard: $0.40 / 1M input, $1.60 / 1M output.
- `gpt-4o-mini-transcribe`: OpenAI lists ≈ $0.003 / minute. A third-party calculator says $0.006/min.
- The current default `gpt-4o-mini` and any "full" model: not checked. [assumed]

**Per-feature default** (cheapest that passes eval; step up only for that feature):

| Feature | Default model class | Step up if | ≈ cost per use |
|---------|---------------------|------------|----------------|
| #7 price book draft | mini | eval fails on extraction | $0.01 (once per org) |
| #4 GBB quote | mini | soft score < 80% | $0.004 |
| #3 photo triage | mini vision | top-3 < bar | $0.004 → $0.02 |
| #6 receipt-line match | mini | precision < 95% | $0.0005 |
| #14 classify / draft | mini | `paid_already` recall < 98% | $0.001 / $0.002 |
| #15+#17 assistant | mini, tools | multi-step fails | $0.006 / question |
| #5 classify reply | mini | — | $0.001 |
| #1 voice (later) | transcribe-mini + mini | — | $0.01–0.02 |
| #2 data plate (later) | mini vision | serial exact-match < 90% | $0.001–0.005 |

**Rough monthly per active shop** [assumed usage: 300 jobs, 60 quotes, 40 assessments, 100 overdue touches, 200 assistant questions]: 60×0.004 + 40×0.01 + 100×0.003 + 200×0.006 + receipts ≈ **$2–4/month**. Adding #1 on every job adds ~$5. That's small next to a subscription [assumed price], so **don't optimise model cost early; optimise quality**. Track the real number in `ai_runs.cost_micros`.

**Build notes for Grok:**
- Extend `src/lib/ai/openai.ts`; keep raw `fetch` (no SDK) and the existing `{ok, reason}` result style.
- Put a price table in code (`src/lib/ai/pricing.ts`) keyed by model so `cost_micros` is computed per run. It must be updated when OpenAI changes prices.
- Keep `AI_MODEL` as a global override, and add `AI_MODEL_<FEATURE>` per-feature overrides.
- OpenAI API data is not used for training by default [assumed from OpenAI's published policy; verify and note in the privacy page, which already lists processors].

---

## 7. Eval approach

**Prod can't supply evals** (§1). Build them by hand, small and real:

1. **Fixtures live in the repo:** `evals/<feature>/<case>.json` with `input` + `golden`. Photos are in `evals/<feature>/media/`, kept small and free of customer PII. Use public images only (D13).
2. **Sources:**
   - Kabir writes the golden answers for #3, #4 and #7 against a **made-up shop** with its own made-up price book (D13). No real shop's data goes in the repo. Risk: the answers are less realistic than a working tradesperson's, so the live `ai_outcomes` numbers (step 6) matter more.
   - Synthetic customer emails for #14 and #5, written by hand to be messy.
   - A seeded fixture org (two orgs, for the leakage test) for the assistant, where every answer is computable.
3. **Runner:** `npm run eval -- <feature>` calls the real model, scores the output, and writes `evals/reports/<feature>-<date>.md` with the score, cost and failures. **It does not run in CI**, because it calls a paid API. CI runs the *scorers* on a stored output file, so scorer bugs are caught for free.
4. **Scorers are deterministic wherever possible:** exact match (ids, serials, numbers), set precision/recall (line items), rule checks (price equals book, tiers increase). Use a human-rated soft score only where taste matters (#4 tiers, #3 diagnosis); Kabir rates from the report.
5. **Gate:** a feature can't be flag-enabled for a real org until its bar (in §4) passes. Any prompt change bumps `prompt_version` and reruns the eval.
6. **After launch:** `ai_outcomes` is the live eval. A weekly query per feature shows % accepted as-is / edited / discarded. Edited and discarded cases get copied (with PII scrubbed) into fixtures. This is how the set grows into the "real jobs with known answers" the brief asked for.

---

## 8. What exists vs what Grok builds

| Area | Exists [seen] | Grok builds |
|------|---------------|-------------|
| LLM client | `openAiChat` (chat + tools, raw fetch) | structured output, images, audio, `runAi()` logging wrapper, pricing table, per-feature model env |
| Propose→confirm | `backoffice_proposals`, Exception desk, worker sweeps, 15 types | new types (`price.margin_drift`, `invoice.collections_next`, `invoice.reply_triage`, quote reason), edit-before-confirm, reject reasons |
| Outcome capture | `decision_note` free text | `ai_runs`, `ai_outcomes`, proposal columns |
| Equipment | nothing | `equipment`, `job_equipment`, manual UI on site/customer |
| Photos | `visit-photos` bucket, job photo upload | real assessment upload page (F5) |
| Receipts | Document AI expense parse | receipt-line → item matching for #6 |
| Email | Resend outbound | Resend inbound → `inbound_messages` (F4) |
| Price book | table + UI, no cost | cost link, AI draft flow (#7) |
| Quotes | services jsonb, optional lines, follow-up proposal | tiers (D6), GBB draft, decline reason |
| Assistant | nothing | Ask JobsFlow panel, ~10 read tools, proposal tool, help index |
| Evals | nothing | `evals/` fixtures, runner, scorers, reports |
| Intake/dispatch AI | **Becca. Don't touch. Never merge #20/#21.** | nothing |

**Build order for Grok (one PR each, migrations reviewed by Kabir before prod):**
F1 → F2 → F3 → #7 → F6 → #4 → F5 → #3 → #6 → F4 → #14 → #15+#17 → #5 → (later) #1 → #2 → #8.

---

## 9. Open questions

All eight were answered by Kabir on 2026-12-13; see D6–D13 in §0. One thing is still open:

- **Retention of uploaded customer photos and inbound email bodies** (D11 covered AI logs only). Until decided, they live as long as the record they belong to.

---

*Sources for prices: [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [gpt-4o-mini-transcribe](https://developers.openai.com/api/docs/models/gpt-4o-mini-transcribe), [gpt-4.1-mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) — read via search snippets 2026-12-13, not opened directly.*
