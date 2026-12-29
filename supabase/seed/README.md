# Demo seed — Edwards Commercial HVAC (Greg Edwards)

Product: **Jobsflow**. Repo / package name remains `proflow` for now.

## What the TypeScript seed is

When a named demo org first loads empty (`seeded_at` null), `src/lib/workspace/store.ts` persists:

- `DEFAULT_SETTINGS` — Greg Edwards / Edwards Commercial HVAC
- `DEFAULT_CUSTOMERS` / `DEFAULT_MEMBERS` / `DEFAULT_CREWS` / `DEFAULT_JOBS` / quotes / invoices / assessments

Demo org slugs (`src/lib/ids.ts`):

- `edwards-hvac` (canonical after Jobsflow cutover)
- `simply-simp` (legacy — still densifies if an old org has not been renamed yet)

Primary demo owner member: **Greg Edwards** (`mem-owner`, `greg@edwardshvac.demo`).  
No seed script invents Auth passwords — sign-in uses whatever Auth users Kabir already created for the hosted project.

## Hosted Supabase

Project id (from prior work): `lxoucepyyigltrwvslpx`  
URL shape: `https://lxoucepyyigltrwvslpx.supabase.co`  
Do **not** invent or commit `service_role` / DB passwords. Use the Supabase SQL editor or CLI with secrets you already hold.

### A. Safe / non-destructive (default)

1. Apply migrations (includes `20261208030000_jobsflow_edwards_hvac_demo.sql`):
   - Supabase Dashboard → SQL / Migrations, **or**
   - `supabase db push` against the linked project (only if your local CLI is already linked; do not invent tokens).
2. That migration:
   - Renames org slug `simply-simp` → `edwards-hvac` and patches settings toward Edwards HVAC
   - Soft-updates a few day-of board job titles/services
   - Does **not** delete customers/jobs or re-run the full TypeScript seed
3. For a **new** empty demo org with slug `edwards-hvac`, open the app as an org member — `ensureWorkspace` seeds once when `seeded_at` is null.

### B. Full reseed (destructive — Kabir go required)

Only when Kabir explicitly wants the hosted demo wiped and rebuilt from current TypeScript defaults:

1. In Supabase SQL editor, identify the demo org:

```sql
select id, name, slug, seeded_at
from public.organizations
where slug in ('edwards-hvac', 'simply-simp');
```

2. Replace `:org_id` and run (wipes **that org’s** domain rows only):

```sql
-- DESTRUCTIVE — demo org only. Do not run against real customer tenants.
begin;
delete from public.invoices where organization_id = :org_id;
delete from public.timesheet_entries where organization_id = :org_id;
delete from public.expenses where organization_id = :org_id;
delete from public.inventory_movements where organization_id = :org_id and job_id is not null;
delete from public.parts_requests where organization_id = :org_id;
update public.jobs set status = 'cancelled', on_site_accumulated_ms = 0 where organization_id = :org_id;
delete from public.jobs where organization_id = :org_id;
delete from public.quotes where organization_id = :org_id;
delete from public.assessments where organization_id = :org_id;
delete from public.customer_notes where organization_id = :org_id;
delete from public.sites where organization_id = :org_id;
delete from public.customers where organization_id = :org_id;
delete from public.crews where organization_id = :org_id;
-- Keep organization_members / auth users; refresh roster via app seed members upsert.
delete from public.team_members where organization_id = :org_id;
update public.organizations
set seeded_at = null,
    name = 'Edwards Commercial HVAC',
    slug = 'edwards-hvac'
where id = :org_id;
commit;
```

3. Reload the Jobsflow app signed in as a member of that org — empty + `seeded_at` null triggers `persistSeed` with the HVAC defaults.

If table names differ slightly in your project (e.g. inventory / parts / checklists), delete those org-scoped rows the same way before clearing `seeded_at`. Inspect with `\dt` / Dashboard table list first.

## Local / empty browser

With no Supabase session, localStorage seed paths still hydrate Greenfield demos from the same `DEFAULT_*` constants. Clear `proflow.*` keys or use an empty profile to see Greg’s HVAC world.
