-- Parchi: DPDP consent record and "delete my account".
--
-- Additive only: nothing existing changes.
--
-- consents: one row per notice version the account holder agreed to, with the
-- server's time. The account holder also confirms they have permission from
-- the other adults whose records they add, and are the parent or guardian of
-- any child (one login per family).
--
-- Withdrawing consent = deleting the account. delete_my_account() removes the
-- caller's own user; families, records and consents go with it (on delete
-- cascade). Stored photos and recordings are removed by the app's server
-- through the Storage API before this is called.

create table public.consents (
  user_id uuid not null references auth.users (id) on delete cascade,
  notice_version text not null check (length(notice_version) between 1 and 40),
  family_permission boolean not null check (family_permission),
  accepted_at timestamptz not null default now(),
  primary key (user_id, notice_version)
);

alter table public.consents enable row level security;

create policy consents_read on public.consents
  for select to authenticated using (user_id = (select auth.uid()));

-- Records the caller's consent to one notice version. Safe to call again.
create function public.record_consent(p_version text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_version is null or length(p_version) not between 1 and 40 then
    raise exception 'bad version' using errcode = '22023';
  end if;
  insert into public.consents (user_id, notice_version, family_permission)
  values (uid, p_version, true)
  on conflict (user_id, notice_version) do nothing;
end $$;

-- Whether the caller agreed to this notice version.
create function public.has_consent(p_version text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.consents c
    where c.user_id = (select auth.uid()) and c.notice_version = p_version
  );
$$;

-- What every sync needs first, in one call: the caller's family (created on
-- first use) and whether they agreed to this notice version.
create function public.sync_start(p_version text)
returns table (family_id uuid, consented boolean)
language plpgsql security definer set search_path = '' as $$
begin
  family_id := public.ensure_family();
  consented := public.has_consent(p_version);
  return next;
end $$;

-- Deletes the caller's own account and, by cascade, the family's backup.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end $$;

revoke all on public.consents from anon, authenticated, public;
grant select on public.consents to authenticated;

revoke all on function public.record_consent(text) from anon, authenticated, public;
revoke all on function public.has_consent(text) from anon, authenticated, public;
revoke all on function public.sync_start(text) from anon, authenticated, public;
revoke all on function public.delete_my_account() from anon, authenticated, public;
grant execute on function public.record_consent(text) to authenticated;
grant execute on function public.has_consent(text) to authenticated;
grant execute on function public.sync_start(text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
