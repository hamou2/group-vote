const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0' },
});

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Map([
  ['image/jpeg', { extension: 'jpg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }],
  ['image/png', { extension: 'png', matches: (b) => [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v) }],
  ['image/webp', { extension: 'webp', matches: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 }],
]);

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function participantForToken(env, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 256) return null;
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!base || !key) throw new Error('Supabase server environment is incomplete.');
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const sessionQuery = new URLSearchParams({
    select: 'participant_id,expires_at_ms',
    token_hash: `eq.${await sha256Hex(token)}`,
    limit: '1',
  });
  const sessionResponse = await fetch(`${base}/rest/v1/participant_sessions?${sessionQuery}`, {
    headers, signal: AbortSignal.timeout(8000),
  });
  if (!sessionResponse.ok) throw new Error('Participant session lookup failed.');
  const sessions = await sessionResponse.json();
  const session = Array.isArray(sessions) ? sessions[0] : null;
  if (!session || Number(session.expires_at_ms) <= Date.now()) return null;

  const personQuery = new URLSearchParams({
    select: 'id',
    id: `eq.${session.participant_id}`,
    deleted_at: 'is.null',
    limit: '1',
  });
  const personResponse = await fetch(`${base}/rest/v1/participants?${personQuery}`, {
    headers, signal: AbortSignal.timeout(8000),
  });
  if (!personResponse.ok) throw new Error('Participant lookup failed.');
  const people = await personResponse.json();
  return Array.isArray(people) ? people[0] || null : null;
}

export async function onRequestPost({ request, env }) {
  try {
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_PHOTO_BYTES + 64 * 1024) {
      return json({ error: 'حجم الصورة أكبر من 5 ميجا.' }, 413);
    }
    const form = await request.formData();
    const token = form.get('token');
    const file = form.get('file');
    if (!(file instanceof File) || !ALLOWED_TYPES.has(file.type) || file.size < 12 || file.size > MAX_PHOTO_BYTES) {
      return json({ error: 'الصورة غير صالحة أو أكبر من 5 ميجا. استخدم JPG أو PNG أو WEBP.' }, 400);
    }

    const participant = await participantForToken(env, token);
    if (!participant) return json({ error: 'انتهت الجلسة، سجّل دخولك من جديد.' }, 401);

    const type = ALLOWED_TYPES.get(file.type);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!type.matches(bytes)) return json({ error: 'محتوى الصورة لا يطابق نوع الملف.' }, 400);

    const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
    const cutoff = new Date(Date.now() - 30_000).toISOString();
    const rateQuery = new URLSearchParams({
      id: `eq.${participant.id}`,
      or: `(last_photo_upload_at.is.null,last_photo_upload_at.lt.${cutoff})`,
    });
    const rateLimit = await fetch(`${base}/rest/v1/participants?${rateQuery}`, {
      method: 'PATCH',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ last_photo_upload_at: new Date().toISOString() }),
      signal: AbortSignal.timeout(8000),
    });
    if (!rateLimit.ok) throw new Error('Participant photo rate-limit update failed.');
    const allowed = await rateLimit.json();
    if (!Array.isArray(allowed) || !allowed.length) {
      return json({ error: 'استنى نصف دقيقة قبل رفع صورة تانية.' }, 429);
    }
    const objectPath = `photos/${crypto.randomUUID()}.${type.extension}`;
    const upload = await fetch(`${base}/storage/v1/object/participant-photos/${objectPath}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'content-type': file.type,
        'cache-control': 'public, max-age=31536000, immutable',
        'x-upsert': 'false',
      },
      body: bytes,
      signal: AbortSignal.timeout(15000),
    });
    if (!upload.ok) {
      console.error('Participant photo upload failed', upload.status, (await upload.text()).slice(0, 200));
      return json({ error: 'تعذّر رفع الصورة، جرّب تاني.' }, 502);
    }

    const photoUrl = `${base}/storage/v1/object/public/participant-photos/${objectPath}`;
    return json({ photo_url: photoUrl });
  } catch (error) {
    console.error('Participant photo endpoint failed', error);
    return json({ error: 'تعذّر رفع الصورة حاليًا.' }, 503);
  }
}
