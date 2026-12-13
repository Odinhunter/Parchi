-- Parchi cloud backup.
--
-- One family per account today (family_members allows sharing later). Each
-- record the phone confirmed is kept as the exact validated JSON the phone
-- holds (lossless round trip), with relational views on top for queries.
--
-- Security model: the app's server only ever uses the publishable key plus the
-- signed-in user's own token, so these row rules are what keep families apart.
-- Families and memberships have no write rules at all: they are created only
-- by ensure_family(), for the caller and nobody else.

-- Tables ---------------------------------------------------------------------

create table public.families (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner')),
  created_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index family_members_user_idx on public.family_members (user_id);

-- kind: person | visit | dose | paper | history | settings.
-- The primary key includes family_id: the sample family's ids are fixed, so
-- two accounts can both hold "the same" sample record without clashing.
-- A deleted record keeps its row (deleted_at set, record emptied) so other
-- phones learn about the delete.
create table public.records (
  family_id uuid not null references public.families (id) on delete cascade,
  kind text not null check (kind in ('person', 'visit', 'dose', 'paper', 'history', 'settings')),
  id text not null check (length(id) between 1 and 200),
  patient_id text check (patient_id is null or length(patient_id) <= 200),
  occurred_at timestamptz,
  record jsonb check (record is null or pg_column_size(record) < 256000),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (family_id, kind, id),
  check (deleted_at is not null or record is not null)
);
create index records_family_updated_idx on public.records (family_id, updated_at, kind, id);
create index records_family_patient_idx on public.records (family_id, patient_id, kind, occurred_at);

-- Only the server's clock decides "newer", never a phone's.
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

create trigger records_touch before insert or update on public.records
for each row execute function public.touch_updated_at();

-- Membership check used by every row rule --------------------------------------

create function public.is_family_member(fid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.family_members m
    where m.family_id = fid and m.user_id = (select auth.uid())
  );
$$;

-- Row rules ----------------------------------------------------------------------

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.records enable row level security;

create policy families_read on public.families
  for select to authenticated using (public.is_family_member(id));

create policy members_read on public.family_members
  for select to authenticated using (user_id = (select auth.uid()));

create policy records_read on public.records
  for select to authenticated using (public.is_family_member(family_id));
create policy records_insert on public.records
  for insert to authenticated with check (public.is_family_member(family_id));
create policy records_update on public.records
  for update to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

-- Functions -----------------------------------------------------------------------

-- The caller's family, created on first use. Safe to call any number of times.
create function public.ensure_family() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  fid uuid;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  insert into public.families (owner_user_id) values (uid)
    on conflict (owner_user_id) do nothing;
  select f.id into fid from public.families f where f.owner_user_id = uid;
  insert into public.family_members (family_id, user_id, role) values (fid, uid, 'owner')
    on conflict do nothing;
  return fid;
end $$;

-- Saves one batch of changes in one transaction. Runs as the caller, so the
-- row rules above apply to every write.
--   upserts: [{kind, id, patient_id, occurred_at, record}]
--   deletes: [{kind, id}]
-- A deleted record is never brought back by an upsert (a phone that was
-- offline cannot resurrect it), except a dose: "taken", undone, then taken
-- again is the same dose key.
-- More than 20 deletes (not counting doses) need confirm = true, so a bug on a
-- phone cannot wipe a family's backup in one go.
create function public.push_changes(p_family uuid, p_upserts jsonb, p_deletes jsonb, p_confirm boolean default false)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  big_deletes int;
begin
  if not public.is_family_member(p_family) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_upserts, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_deletes, '[]'::jsonb)) <> 'array' then
    raise exception 'bad payload' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_upserts, '[]'::jsonb)) > 200 or jsonb_array_length(coalesce(p_deletes, '[]'::jsonb)) > 500 then
    raise exception 'batch too big' using errcode = '22023';
  end if;

  select count(*) into big_deletes
  from jsonb_to_recordset(coalesce(p_deletes, '[]'::jsonb)) as d (kind text, id text)
  where d.kind <> 'dose';
  if big_deletes > 20 and not coalesce(p_confirm, false) then
    raise exception 'too many deletes' using errcode = 'P0001', hint = 'too_many_deletes';
  end if;

  insert into public.records as r (family_id, kind, id, patient_id, occurred_at, record)
  select p_family, u.kind, u.id, u.patient_id, u.occurred_at, u.record
  from jsonb_to_recordset(coalesce(p_upserts, '[]'::jsonb))
    as u (kind text, id text, patient_id text, occurred_at timestamptz, record jsonb)
  where u.record is not null
  on conflict (family_id, kind, id) do update
    set patient_id = excluded.patient_id,
        occurred_at = excluded.occurred_at,
        record = excluded.record,
        deleted_at = null
    where r.deleted_at is null or r.kind = 'dose';

  insert into public.records as r (family_id, kind, id, record, deleted_at)
  select p_family, d.kind, d.id, null, clock_timestamp()
  from jsonb_to_recordset(coalesce(p_deletes, '[]'::jsonb)) as d (kind text, id text)
  on conflict (family_id, kind, id) do update
    set record = null, deleted_at = clock_timestamp();
end $$;

-- Changes since a point, oldest first, in pages. p_since gets 30 seconds of
-- overlap, because a transaction that commits late can carry an earlier time.
-- Paging inside one sync uses the exact (updated_at, kind, id) of the last row.
create function public.pull_changes(
  p_family uuid,
  p_since timestamptz,
  p_after_at timestamptz,
  p_after_kind text,
  p_after_id text,
  p_limit int default 200
)
returns table (kind text, id text, record jsonb, updated_at timestamptz, deleted boolean)
language sql stable security invoker set search_path = '' as $$
  select r.kind, r.id, r.record, r.updated_at, r.deleted_at is not null
  from public.records r
  where r.family_id = p_family
    and (p_since is null or r.updated_at > p_since - interval '30 seconds')
    and (p_after_at is null or (r.updated_at, r.kind, r.id) > (p_after_at, p_after_kind, p_after_id))
  order by r.updated_at, r.kind, r.id
  limit least(greatest(coalesce(p_limit, 200), 1), 200);
$$;

-- Relational views (they run as the caller, so the row rules apply) ---------------

create view public.patients with (security_invoker = true) as
select
  r.family_id,
  r.id as patient_id,
  r.record ->> 'name' as name,
  r.record ->> 'relation' as relation,
  r.record ->> 'sex' as sex,
  (r.record ->> 'birthYear')::int as birth_year,
  r.record ->> 'language' as language,
  (r.record ->> 'sample')::boolean as sample,
  r.updated_at
from public.records r
where r.kind = 'person' and r.deleted_at is null;

create view public.visits with (security_invoker = true) as
select
  r.family_id,
  r.id as visit_id,
  r.patient_id,
  r.occurred_at as visit_at,
  r.record -> 'plan' ->> 'speaker' as speaker,
  r.record -> 'plan' ->> 'problem' as problem,
  r.record -> 'plan' ->> 'nextStep' as next_step,
  r.record ->> 'language' as language,
  jsonb_array_length(coalesce(r.record -> 'plan' -> 'medicines', '[]'::jsonb)) as medicine_count,
  r.updated_at
from public.records r
where r.kind = 'visit' and r.deleted_at is null;

create view public.medication_orders with (security_invoker = true) as
select
  r.family_id,
  r.id as visit_id,
  r.patient_id,
  r.occurred_at as prescribed_at,
  m ->> 'id' as medicine_id,
  m ->> 'name' as name,
  m ->> 'strength' as strength,
  m ->> 'dose' as dose,
  m ->> 'salt' as salt,
  array(select jsonb_array_elements_text(coalesce(m -> 'timing', '[]'::jsonb))) as timing,
  m ->> 'food' as food,
  (m ->> 'days')::int as days,
  m ->> 'nameStatus' as name_status,
  r.record -> 'plan' ->> 'speaker' as speaker
from public.records r
cross join lateral jsonb_array_elements(coalesce(r.record -> 'plan' -> 'medicines', '[]'::jsonb)) as m
where r.kind = 'visit' and r.deleted_at is null;

create view public.lab_observations with (security_invoker = true) as
select
  r.family_id,
  r.id as document_id,
  r.patient_id,
  (r.record ->> 'date')::date as observed_on,
  (p.ord - 1)::int as page,
  t ->> 'name' as test_name,
  t ->> 'value' as value_text,
  case when (t ->> 'value') ~ '^\s*-?\d+(\.\d+)?\s*$' then (t ->> 'value')::numeric end as value_num,
  t ->> 'unit' as unit,
  t ->> 'range' as printed_range,
  t ->> 'flag' as printed_flag,
  t ->> 'outside' as outside_printed_range
from public.records r
cross join lateral jsonb_array_elements(coalesce(r.record -> 'pageReadings', '[]'::jsonb)) with ordinality as p (reading, ord)
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(p.reading) = 'object' then coalesce(p.reading -> 'tests', '[]'::jsonb) else '[]'::jsonb end
) as t
where r.kind = 'paper' and r.deleted_at is null and r.record ->> 'kind' = 'lab';

create view public.dose_log with (security_invoker = true) as
select
  r.family_id,
  r.patient_id,
  split_part(r.id, ':', 1) as visit_id,
  split_part(r.id, ':', 2) as medicine_id,
  split_part(r.id, ':', 3) as dose_date,
  split_part(r.id, ':', 4) as slot,
  case when r.deleted_at is null then 'taken' else 'undone' end as status,
  r.occurred_at as taken_at,
  r.updated_at
from public.records r
where r.kind = 'dose';

-- Grants: nothing for anonymous callers; signed-in users get exactly what the
-- row rules allow, and only through these doors. ---------------------------------

revoke all on public.families, public.family_members, public.records from anon, authenticated, public;
revoke all on public.patients, public.visits, public.medication_orders, public.lab_observations, public.dose_log
  from anon, authenticated, public;
grant select on public.families, public.family_members to authenticated;
grant select, insert, update on public.records to authenticated;
grant select on public.patients, public.visits, public.medication_orders, public.lab_observations, public.dose_log
  to authenticated;

revoke all on function public.touch_updated_at() from anon, authenticated, public;
revoke all on function public.is_family_member(uuid) from anon, authenticated, public;
revoke all on function public.ensure_family() from anon, authenticated, public;
revoke all on function public.push_changes(uuid, jsonb, jsonb, boolean) from anon, authenticated, public;
revoke all on function public.pull_changes(uuid, timestamptz, timestamptz, text, text, int) from anon, authenticated, public;
grant execute on function public.is_family_member(uuid) to authenticated;
grant execute on function public.ensure_family() to authenticated;
grant execute on function public.push_changes(uuid, jsonb, jsonb, boolean) to authenticated;
grant execute on function public.pull_changes(uuid, timestamptz, timestamptz, text, text, int) to authenticated;
