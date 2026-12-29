-- 1) Recording a payment takes an optional id made by the payment form. Saving
--    the same id again returns the first payment instead of adding another.
--    The id is optional, so the app already running keeps working.
drop function if exists public.record_invoice_payment(text, text, bigint, date, text);

create function public.record_invoice_payment(
  p_invoice_id text,
  p_method text,
  p_amount_cents bigint,
  p_received_on date,
  p_reference text,
  p_payment_id text default null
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
begin
  inv := public.invoice_for_payment(p_invoice_id);

  -- After the lock: the same form saved again returns the first payment.
  if p_payment_id is not null then
    select * into pay from public.payments
    where id = p_payment_id and invoice_id = inv.id;
    if found then
      return jsonb_build_object(
        'invoice', public.invoice_json_with_staff(inv),
        'payment', to_jsonb(pay)
      );
    end if;
  end if;

  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  if p_received_on is null then
    raise exception 'Enter the date the payment was received';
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
    id, organization_id, invoice_id, method, amount_cents, received_on, reference
  ) values (
    coalesce(p_payment_id, 'pay_' || replace(gen_random_uuid()::text, '-', '')),
    inv.organization_id, inv.id, p_method, p_amount_cents, p_received_on,
    trim(coalesce(p_reference, ''))
  )
  returning * into pay;

  inv := public.invoice_apply_payments(inv.id, 'Payment recorded · ' || public.payment_summary(pay));
  return jsonb_build_object('invoice', public.invoice_json_with_staff(inv), 'payment', to_jsonb(pay));
end;
$$;

revoke all on function public.record_invoice_payment(text, text, bigint, date, text, text) from public, anon;
grant execute on function public.record_invoice_payment(text, text, bigint, date, text, text) to authenticated;

-- 2) Portal customers load only their own invoices that have been sent.
--    Office and tech access uses a separate policy and does not change.
drop policy if exists invoices_portal_select on public.invoices;
create policy invoices_portal_select on public.invoices
  for select to authenticated
  using (
    status in ('sent', 'overdue', 'paid')
    and customer_id in (select public.current_user_portal_customer_ids())
  );

-- 3) The same for quotes: portal customers load only quotes that have been sent.
drop policy if exists quotes_portal_select on public.quotes;
create policy quotes_portal_select on public.quotes
  for select to authenticated
  using (
    status in ('sent', 'accepted', 'declined', 'expired')
    and customer_id in (select public.current_user_portal_customer_ids())
  );

notify pgrst, 'reload schema';
