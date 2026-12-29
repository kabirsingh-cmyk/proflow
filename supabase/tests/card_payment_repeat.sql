-- Card payment repeat: the same Stripe session can be recorded again on a paid
-- invoice, a different session is still refused, and the lookup runs after the
-- invoice lock. Run after 20270203010000_card_payment_repeat.sql.
-- The whole script rolls back. Do not run against hosted Supabase.
--
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/card_payment_repeat.sql
--
-- Expect NOTICE lines that start with PASS.

begin;

select set_config('request.jwt.claim.role', 'service_role', true);
select set_config(
  'request.jwt.claims',
  json_build_object('role', 'service_role')::text,
  true
);

do $$
declare
  v_org uuid := gen_random_uuid();
  v_customer text := 'cus-card-payment-repeat';
  v_invoice text := 'inv-card-payment-repeat';
  v_void text := 'inv-card-payment-repeat-void';
  v_over text := 'inv-card-payment-repeat-over';
  v_session text := 'cs_card_payment_repeat';
  v_other text := 'cs_card_payment_repeat_other';
  v_amount bigint := 5000;
  v_first jsonb;
  v_again jsonb;
  v_count integer;
  v_caught text;
  v_def text;
  v_lock integer;
  v_pay integer;
begin
  insert into public.organizations (id, name, slug, settings)
  values (
    v_org,
    'Card repeat shop',
    'card-repeat-' || substr(v_org::text, 1, 8),
    '{}'::jsonb
  );

  insert into public.customers (id, organization_id, company_name)
  values (v_customer, v_org, 'Card Co');

  insert into public.invoices (
    id, organization_id, number, customer_id, status, issue_date, due_date,
    line_items, tax_rate_bps
  ) values
    (
      v_invoice, v_org, 801, v_customer, 'sent', current_date, current_date + 14,
      '[{"id":"l1","description":"Service","quantity":1,"unitCents":5000}]'::jsonb,
      0
    ),
    (
      v_void, v_org, 802, v_customer, 'void', current_date, current_date + 14,
      '[{"id":"l1","description":"Service","quantity":1,"unitCents":5000}]'::jsonb,
      0
    ),
    (
      v_over, v_org, 803, v_customer, 'sent', current_date, current_date + 14,
      '[{"id":"l1","description":"Service","quantity":1,"unitCents":5000}]'::jsonb,
      0
    );

  v_first := public.record_stripe_invoice_payment(
    v_org, v_invoice, v_amount, current_date, v_session
  );
  if coalesce((v_first->>'duplicate')::boolean, true) then
    raise exception 'first record was marked duplicate';
  end if;

  v_again := public.record_stripe_invoice_payment(
    v_org, v_invoice, v_amount, current_date, v_session
  );
  if coalesce((v_again->>'duplicate')::boolean, false) is not true then
    raise exception 'repeat of the same session was not duplicate';
  end if;
  if (v_again->'payment'->>'id') is distinct from (v_first->'payment'->>'id') then
    raise exception 'repeat did not return the first payment';
  end if;
  select count(*) into v_count
  from public.payments
  where organization_id = v_org and invoice_id = v_invoice;
  if v_count <> 1 then
    raise exception 'repeat left % payments, expected 1', v_count;
  end if;
  raise notice 'PASS same session on a paid invoice returns the first payment';

  begin
    perform public.record_stripe_invoice_payment(
      v_org, v_invoice, v_amount, current_date, v_other
    );
    raise exception 'different session on a paid invoice was accepted';
  exception
    when others then
      v_caught := SQLERRM;
      if v_caught not like '%already paid%' then
        raise exception 'different session failed with %', v_caught;
      end if;
  end;

  begin
    perform public.record_stripe_invoice_payment(
      v_org, v_void, v_amount, current_date, 'cs_card_payment_repeat_void'
    );
    raise exception 'payment on a void invoice was accepted';
  exception
    when others then
      v_caught := SQLERRM;
      if v_caught not like '%Voided%' then
        raise exception 'void invoice failed with %', v_caught;
      end if;
  end;

  begin
    perform public.record_stripe_invoice_payment(
      v_org, v_over, v_amount + 1, current_date, 'cs_card_payment_repeat_over'
    );
    raise exception 'payment above what is owed was accepted';
  exception
    when others then
      v_caught := SQLERRM;
      if v_caught not like '%more than%' then
        raise exception 'overpay failed with %', v_caught;
      end if;
  end;
  raise notice 'PASS paid, void, and overpay are still refused';

  v_def := pg_get_functiondef(
    'public.record_stripe_invoice_payment(uuid, text, bigint, date, text)'::regprocedure
  );
  v_lock := position('for update' in v_def);
  v_pay := position('from public.payments' in v_def);
  if v_lock = 0 or v_pay = 0 or v_lock > v_pay then
    raise exception 'existing payment is not read after the invoice lock';
  end if;
  raise notice 'PASS existing payment is read after the invoice lock';
end;
$$;

rollback;
