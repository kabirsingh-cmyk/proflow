-- Fails when a public table with organization_id has no billing write policies.
-- Run after billing migrations. Exempt tables match the migration loop.
select public.assert_billing_write_policies();
