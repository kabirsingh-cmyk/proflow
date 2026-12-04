-- Applied on Proflow project lxoucepyyigltrwvslpx via MCP as proflow_security_hardening.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.join_organization(text) from public;
revoke all on function public.join_organization(text) from anon;
grant execute on function public.join_organization(text) to authenticated;
