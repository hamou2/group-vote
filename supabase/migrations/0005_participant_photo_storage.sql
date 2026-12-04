-- Public profile photos are intentionally readable, but anonymous clients may
-- only create new small raster images. They cannot list, replace, or delete files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'participant-photos',
  'participant-photos',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists participant_photos_public_insert on storage.objects;
create policy participant_photos_public_insert
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'participant-photos'
    and name like 'photos/%'
  );
