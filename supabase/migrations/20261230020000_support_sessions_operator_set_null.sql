-- FSM-176 / Kabir #61: keep support audit history when an operator deletes
-- their Auth user. operator_user_id becomes nullable + ON DELETE SET NULL
-- (was NOT NULL + CASCADE).

alter table public.support_sessions
  alter column operator_user_id drop not null;

do $$
declare
  fk_name text;
begin
  select con.conname into fk_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'support_sessions'
    and con.contype = 'f'
    and pg_get_constraintdef(con.oid) ilike '%operator_user_id%';

  if fk_name is not null then
    execute format(
      'alter table public.support_sessions drop constraint %I',
      fk_name
    );
  end if;
end $$;

alter table public.support_sessions
  add constraint support_sessions_operator_user_id_fkey
  foreign key (operator_user_id)
  references auth.users (id)
  on delete set null;

comment on column public.support_sessions.operator_user_id is
  'God-admin operator; SET NULL on Auth user delete so session rows remain for audit.';
