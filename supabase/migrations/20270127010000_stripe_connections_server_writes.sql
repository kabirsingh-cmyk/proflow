-- Write stripe_connections from the server only.
--
-- Apply AFTER the app code in the same change is live. The earlier code
-- depends on these grants to connect Stripe.
--
-- Office and above still read the row. The billing_write_* policies stay, so
-- assert_billing_write_policies() still passes.

drop policy if exists stripe_connections_insert on public.stripe_connections;
drop policy if exists stripe_connections_update on public.stripe_connections;
drop policy if exists stripe_connections_delete on public.stripe_connections;

revoke insert, update, delete, truncate on public.stripe_connections
  from anon, authenticated;
