# PR check — MFA restrictive RLS (#59)

After applying `20261230010000_mfa_required_when_enrolled.sql` on hosted Proflow:

1. Enroll TOTP on a test user; complete verify so `auth.mfa_factors.status = 'verified'`.
2. Sign in with password only (do **not** complete MFA) → session JWT `aal` claim is `aal1`.
3. As that session (SQL editor with user JWT, or app with MFA gate temporarily bypassed):

```sql
select count(*) from public.customers;
```

**Expect:** `0` (RESTRICTIVE policy blocks aal1 when factors exist).

4. Complete MFA → `aal2` → same select returns the org’s customers again.
5. A user **without** any verified factor still reads rows at `aal1`.
