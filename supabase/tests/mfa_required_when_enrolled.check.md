# PR check — MFA restrictive RLS via `public.mfa_aal_ok()` (#59 follow-up)

Policies call `public.mfa_aal_ok()` (SECURITY DEFINER). **Do not** grant `SELECT` on `auth.mfa_factors` to `authenticated`.

## Local (`supabase start` + reset)

```bash
npx supabase start
npx supabase db reset
npx supabase db query -f supabase/tests/mfa_aal_ok_local_check.sql
```

Expect NOTICE lines:

| Case | Setup | `select count(*) from customers` |
| --- | --- | --- |
| **A** | authenticated, no verified factors, `aal1` | rows (> 0) |
| **B** | verified factor, `aal1` | **0** |
| **C** | verified factor, `aal2` | rows (> 0) |

Also: `has_table_privilege('authenticated', 'auth.mfa_factors', 'select')` is **false**.

## Hosted (after re-apply post-rollback)

Same three JWT cases. Hosted migration history may already list `mfa_required_when_enrolled` — re-apply the revised SQL via dashboard / `apply_migration` with a **new** version name after Claude review.
