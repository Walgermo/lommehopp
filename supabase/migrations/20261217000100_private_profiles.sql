-- Only the Lommehopp server may read or modify these rows. No client policies.
create table public.lommehopp_profiles (
  owner text primary key check (owner ~ '^[0-9a-f]{64}$'),
  revision uuid not null,
  profile jsonb not null check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 8192)
);
alter table public.lommehopp_profiles enable row level security;
revoke all on public.lommehopp_profiles from public, anon, authenticated;
grant select,insert,update,delete on public.lommehopp_profiles to service_role;
