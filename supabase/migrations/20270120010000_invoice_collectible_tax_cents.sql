-- Put this file in the pull request only.
-- Do not apply it to hosted Supabase unless asked.
--
-- invoice_collectible_cents must use stored tax_cents the same way the app's
-- invoiceTotalCents does. Amounts stay integer cents.

create or replace function public.invoice_collectible_cents(p_invoice public.invoices)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select greatest(
    public.invoice_total_cents(
      p_invoice.line_items,
      p_invoice.tax_rate_bps,
      p_invoice.tax_cents
    ) - public.invoice_jobsflow_credit_cents(p_invoice.id),
    0
  );
$$;

revoke all on function public.invoice_collectible_cents(public.invoices)
  from public, anon, authenticated;
