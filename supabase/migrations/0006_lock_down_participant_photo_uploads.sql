-- Application-managed participant sessions are not Supabase Auth JWTs.
-- Therefore anonymous browser inserts cannot prove object ownership. Route uploads
-- through the authenticated Cloudflare endpoint, which uses the server key.
drop policy if exists participant_photos_public_insert on storage.objects;

-- Serialize uploads per participant to prevent rapid repeated public uploads.
alter table public.participants
  add column if not exists last_photo_upload_at timestamptz;
