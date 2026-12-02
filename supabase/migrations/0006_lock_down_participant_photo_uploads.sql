-- Application-managed participant sessions are not Supabase Auth JWTs.
-- Therefore anonymous browser inserts cannot prove object ownership. Route uploads
-- through the authenticated Cloudflare endpoint, which uses the server key.
drop policy if exists participant_photos_public_insert on storage.objects;
