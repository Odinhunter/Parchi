-- Parchi: photos and recordings in the family's backup.
--
-- Additive only. A private bucket "media"; each family's files sit under its
-- own folder, <family_id>/visit-audio/<visit id>, <family_id>/visit-photo/<visit id>,
-- <family_id>/page/<paper id>.<page>. The app's server reaches it only with
-- the publishable key plus the user's own token, so these rules are what keep
-- families apart, as for records.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 3145728, array['image/jpeg', 'audio/wav'])
on conflict (id) do nothing;

-- Whether an object's path starts with a family folder the caller belongs to.
-- The folder name is checked to look like a uuid before it is cast.
create function public.media_path_allowed(object_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  folder text := split_part(object_name, '/', 1);
begin
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_family_member(folder::uuid);
end $$;

revoke all on function public.media_path_allowed(text) from anon, authenticated, public;
grant execute on function public.media_path_allowed(text) to authenticated;

create policy media_read on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and public.media_path_allowed(name));

create policy media_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and public.media_path_allowed(name));

create policy media_update on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and public.media_path_allowed(name))
  with check (bucket_id = 'media' and public.media_path_allowed(name));

create policy media_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and public.media_path_allowed(name));
