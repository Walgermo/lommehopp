-- Legacy players can link in place. A verified identity belongs to one skier,
-- even if two registration requests race. No email in the game table.
alter table public.lommehopp_profiles
  add column auth_user_id uuid unique references auth.users(id) on delete cascade;

-- Older deployments must not create unlinked profiles. Existing players can
-- still update their gear before linking. Never rebind a verified profile.
create function public.lommehopp_require_identity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.auth_user_id is null then
    raise exception 'Email verification required' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and old.auth_user_id is not null and new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'Identity cannot be changed' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.lommehopp_require_identity() from public, anon, authenticated;
create trigger lommehopp_identity before insert or update of auth_user_id on public.lommehopp_profiles
for each row execute function public.lommehopp_require_identity();
