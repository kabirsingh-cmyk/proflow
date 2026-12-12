-- Per-customer labor rate override.
--
-- Shops set their labor rate in Business settings (organizations.settings
-- laborRateCents). A customer can have a different rate (contract pricing,
-- a property manager's negotiated rate); time & materials invoices for that
-- customer use it instead. Null = use the shop rate.

alter table public.customers
  add column if not exists labor_rate_cents integer
    check (labor_rate_cents is null or labor_rate_cents > 0);
