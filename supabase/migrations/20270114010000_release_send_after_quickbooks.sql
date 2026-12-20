-- Retention release send after a QuickBooks push.
-- The push updates qbo_* columns, and invoices_bump_version raises version.
-- Marking the release sent must still succeed when the frozen lines and tax
-- are unchanged. A real edit to those fields still refuses the mark.
--
-- Replaces:
--   public.mark_invoice_sent_with_retention(text, bigint, timestamptz, text)
--
-- Do not apply to hosted Supabase unless asked.

create or replace function public.mark_invoice_sent_with_retention(
  p_id text,
  p_expected_version bigint,
  p_sent_at timestamptz,
  p_sent_via text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.invoices;
  v_job public.jobs;
  v_role text := coalesce(auth.role(), '');
begin
  select * into v_inv from public.invoices where id = p_id;
  if not found then
    return null;
  end if;

  if v_inv.job_id is not null then
    v_job := public.lock_job_retention(v_inv.job_id);
  end if;

  if v_role <> 'service_role' then
    if v_inv.organization_id not in (select public.current_user_org_ids()) then
      return null;
    end if;
    if not public.current_user_is_office_or_above(v_inv.organization_id) then
      raise exception 'Only owners, admins, or office can send invoices' using errcode = '42501';
    end if;
  end if;

  select * into v_inv from public.invoices where id = p_id for update;
  if not found or v_inv.version is distinct from p_expected_version then
    return null;
  end if;
  if v_inv.status in ('void', 'paid') then
    raise exception 'This invoice cannot be marked sent' using errcode = '22023';
  end if;

  -- QuickBooks bookkeeping bumps version and leaves the frozen amount alone.
  -- Refuse only when the release content no longer matches the freeze.
  if v_inv.is_retention_release and v_inv.status = 'draft' then
    if v_inv.retention_release_frozen_at is null then
      raise exception 'This release was not frozen before send' using errcode = '22023';
    end if;
    if v_inv.line_items is distinct from v_inv.retention_release_frozen_lines
      or v_inv.tax_rate_bps is distinct from v_inv.retention_release_frozen_tax_bps
      or v_inv.tax_cents is distinct from v_inv.retention_release_frozen_tax_cents
    then
      raise exception 'This release changed after it was prepared to send' using errcode = '22023';
    end if;
  end if;

  update public.invoices
  set status = 'sent',
      sent_at = coalesce(p_sent_at, now()),
      sent_via = nullif(p_sent_via, ''),
      paid_at = null,
      send_started_at = null,
      retention_release_frozen_at = null,
      retention_release_frozen_version = null,
      retention_release_frozen_lines = null,
      retention_release_frozen_tax_bps = null,
      retention_release_frozen_tax_cents = null,
      updated_at = now()
  where id = p_id
    and version = p_expected_version
  returning * into v_inv;

  if not found then
    return null;
  end if;

  -- Sent amount stays as frozen. Refresh a different open draft, if one exists.
  if v_inv.job_id is not null then
    perform public.sync_release_draft(v_inv.job_id);
  end if;

  select * into v_inv from public.invoices where id = p_id;
  return public.invoice_json_with_staff(v_inv);
end;
$$;

revoke all on function public.mark_invoice_sent_with_retention(text, bigint, timestamptz, text) from public, anon;
grant execute on function public.mark_invoice_sent_with_retention(text, bigint, timestamptz, text) to authenticated, service_role;
