-- Stripe Connect (Express) per organization + webhook payment recording.
--
-- Jobsflow is the Connect platform; each shop gets one connected account.
-- Portal card pay uses Checkout on that account. Money moves only when Stripe
-- confirms checkout.session.completed — the webhook records a payments row
-- via record_stripe_invoice_payment (service_role), never a fake portal mark-paid.

create table if not exists public.stripe_connections (
  organization_id uuid primary key
    references public.organizations (id) on delete cascade,
  stripe_account_id text not null unique,
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  disabled_reason text,
  requirements_due text[] not null default '{}',
  connected_by uuid,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stripe_connections_account_idx
  on public.stripe_connections (stripe_account_id);

alter table public.stripe_connections enable row level security;

drop policy if exists stripe_connections_select on public.stripe_connections;
create policy stripe_connections_select on public.stripe_connections
  for select to authenticated
  using (public.current_user_is_office_or_above(organization_id));

drop policy if exists stripe_connections_insert on public.stripe_connections;
create policy stripe_connections_insert on public.stripe_connections
  for insert to authenticated
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists stripe_connections_update on public.stripe_connections;
create policy stripe_connections_update on public.stripe_connections
  for update to authenticated
  using (public.current_user_is_office_or_above(organization_id))
  with check (public.current_user_is_office_or_above(organization_id));

drop policy if exists stripe_connections_delete on public.stripe_connections;
create policy stripe_connections_delete on public.stripe_connections
  for delete to authenticated
  using (public.current_user_is_office_or_above(organization_id));

revoke all on public.stripe_connections from anon;
grant select, insert, update, delete on public.stripe_connections to authenticated;
grant select, insert, update, delete on public.stripe_connections to service_role;

-- Idempotency for Stripe Checkout sessions (reference = 'stripe:' || session_id).
create unique index if not exists payments_stripe_reference_uidx
  on public.payments (organization_id, reference)
  where reference like 'stripe:%';

-- Portal: can this shop take card pay? Read-only, own portal org only.
create or replace function public.portal_stripe_charges_enabled(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select c.charges_enabled
      from public.stripe_connections c
      where c.organization_id = p_org
        and p_org in (select public.current_user_portal_org_ids())
      limit 1
    ),
    false
  );
$$;

revoke all on function public.portal_stripe_charges_enabled(uuid) from public, anon;
grant execute on function public.portal_stripe_charges_enabled(uuid) to authenticated;

-- Webhook writer: record a card payment after Checkout succeeds.
-- Idempotent on p_stripe_session_id. Service role only (no signed-in office user).
create or replace function public.record_stripe_invoice_payment(
  p_org uuid,
  p_invoice_id text,
  p_amount_cents bigint,
  p_received_on date,
  p_stripe_session_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  pay public.payments;
  v_paid bigint;
  v_total bigint;
  v_ref text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the Stripe webhook can record card payments';
  end if;
  if p_org is null or p_invoice_id is null or p_stripe_session_id is null
    or trim(p_stripe_session_id) = '' then
    raise exception 'Missing Stripe payment fields';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
  end if;

  v_ref := 'stripe:' || trim(p_stripe_session_id);

  select * into pay
  from public.payments
  where organization_id = p_org and reference = v_ref
  limit 1;
  if found then
    select * into inv from public.invoices where id = pay.invoice_id;
    return jsonb_build_object(
      'invoice', to_jsonb(inv),
      'payment', to_jsonb(pay),
      'duplicate', true
    );
  end if;

  select * into inv
  from public.invoices
  where id = p_invoice_id and organization_id = p_org
  for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  if inv.status = 'void' then
    raise exception 'Voided invoices can''t take payments';
  end if;
  if inv.id like 'qb-inv-%' then
    raise exception 'Record payments for QuickBooks-imported invoices in QuickBooks';
  end if;
  if inv.status = 'paid' then
    raise exception 'This invoice is already paid';
  end if;

  select coalesce(sum(amount_cents), 0) into v_paid
  from public.payments where invoice_id = inv.id;
  v_total := public.invoice_total_cents(inv.line_items, inv.tax_rate_bps);
  if v_paid + p_amount_cents > v_total then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_total - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  insert into public.payments (
    id, organization_id, invoice_id, method, amount_cents, received_on, reference
  ) values (
    'pay_' || replace(gen_random_uuid()::text, '-', ''),
    inv.organization_id, inv.id, 'card', p_amount_cents, p_received_on, v_ref
  )
  returning * into pay;

  inv := public.invoice_apply_payments(
    inv.id,
    'Card payment · Stripe · $' || to_char(p_amount_cents / 100.0, 'FM999,999,999,990.00')
  );
  return jsonb_build_object(
    'invoice', to_jsonb(inv),
    'payment', to_jsonb(pay),
    'duplicate', false
  );
exception
  when unique_violation then
    select * into pay
    from public.payments
    where organization_id = p_org and reference = v_ref
    limit 1;
    select * into inv from public.invoices where id = pay.invoice_id;
    return jsonb_build_object(
      'invoice', to_jsonb(inv),
      'payment', to_jsonb(pay),
      'duplicate', true
    );
end;
$$;

revoke all on function public.record_stripe_invoice_payment(uuid, text, bigint, date, text)
  from public, anon, authenticated;
grant execute on function public.record_stripe_invoice_payment(uuid, text, bigint, date, text)
  to service_role;
