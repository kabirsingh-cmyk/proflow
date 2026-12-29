-- Stripe can send the same payment message twice at once. The check for an
-- existing payment now runs after the invoice is locked; it ran before, so the
-- second message found the invoice paid and the customer was refunded.
-- Otherwise unchanged from 20270119010000.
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
  v_due bigint;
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

  select * into inv
  from public.invoices
  where id = p_invoice_id and organization_id = p_org
  for update;
  if not found then
    raise exception 'Invoice not found';
  end if;
  -- After the lock: a repeat of the same message waits here, then finds the
  -- payment the first one just recorded.
  select * into pay
  from public.payments
  where organization_id = p_org and reference = v_ref
  limit 1;
  if found then
    return jsonb_build_object(
      'invoice', to_jsonb(inv),
      'payment', to_jsonb(pay),
      'duplicate', true
    );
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
  v_due := public.invoice_collectible_cents(inv);
  if v_paid + p_amount_cents > v_due then
    raise exception 'That''s more than the $% still owed',
      to_char(greatest(v_due - v_paid, 0) / 100.0, 'FM999,999,999,990.00');
  end if;

  insert into public.payments (
    id, organization_id, invoice_id, method, amount_cents, received_on, reference,
    stripe_original_cents
  ) values (
    'pay_' || replace(gen_random_uuid()::text, '-', ''),
    inv.organization_id, inv.id, 'card', p_amount_cents, p_received_on, v_ref,
    p_amount_cents
  )
  returning * into pay;

  insert into public.stripe_invoice_charges (
    organization_id, session_id, invoice_id, original_cents, last_collected_cents, received_on
  ) values (
    inv.organization_id, trim(p_stripe_session_id), inv.id, p_amount_cents, p_amount_cents, p_received_on
  )
  on conflict (organization_id, session_id) do nothing;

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
