-- Link assessments → draft quotes for Backoffice quote.from_assessment_propose.
-- Confirm creates the quote and writes assessments.quote_id; never auto-sends.

alter table public.assessments
  add column if not exists quote_id text;

create index if not exists assessments_org_quote_idx
  on public.assessments (organization_id, quote_id)
  where quote_id is not null;

comment on column public.assessments.quote_id is
  'Draft quote created from Exception desk quote.from_assessment_propose Confirm.';
