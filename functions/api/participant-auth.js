import { randomToken, sha256Hex, verifyPassword } from '../_shared/crypto.js';

const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0' },
});

function cleanName(raw) {
  const name = String(raw || '').trim().replace(/\\s+/g, ' ');
  if (!name) return { error: 'الاسم بالكامل مطلوب.' };
  if (name.length < 2) return { error: 'الاسم قصير جدًا، اكتب الاسم بالكامل.' };
  if (name.length > 80) return { error: 'الاسم طويل جدًا.' };
  return { name };
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function publicProfile(participant) {
  if (!participant) return null;
  return {
    id: participant.id,
    full_name: participant.full_name,
    group: participant.group || '',
    gender: participant.gender,
    photo_url: participant.photo_url || '',
    created_date: participant.created_date || '',
  };
}

function ownProfile(participant) {
  return {
    ...publicProfile(participant),
    personal_code: participant.personal_code || '',
    recovery_code: participant.recovery_code || '',
  };
}

function rest(env, table, query = '') {
  const base = String(env.SUPABASE_URL || '').replace(/\\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!base || !key) throw new Error('Supabase server environment is incomplete.');
  return fetch(`${base}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });
}

async function readRows(env, table, query) {
  const response = await rest(env, table, query);
  if (!response.ok) throw new Error(`Supabase read failed for ${table}: ${response.status}`);
  return asArray(await response.json());
}

async function writeRows(env, table, method, query, payload) {
  const base = String(env.SUPABASE_URL || '').replace(/\\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!base || !key) throw new Error('Supabase server environment is incomplete.');
  const response = await fetch(`${base}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 250);
    console.error('Supabase participant auth write failed', table, response.status, detail);
    throw new Error(`Supabase write failed for ${table}: ${response.status}`);
  }
  return response.status === 204 ? [] : asArray(await response.json());
}

async function issueSession(env, participantId) {
  const token = randomToken(32);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await writeRows(env, 'participant_sessions', 'POST', '', {
    id: crypto.randomUUID(),
    participant_id: participantId,
    token_hash: await sha256Hex(token),
    expires_at_ms: expiresAt,
  });
  return token;
}

async function restore(env, token) {
  if (typeof token !== 'string' || token.length < 20) return { participant: null };
  const tokenHash = await sha256Hex(token);
  const query = new URLSearchParams({
    select: 'id,participant_id,expires_at_ms',
    token_hash: `eq.${tokenHash}`,
    limit: '1',
  });
  const sessions = await readRows(env, 'participant_sessions', query.toString());
  const session = sessions[0];
  if (!session || !(Number(session.expires_at_ms) > Date.now())) return { participant: null };

  const participantQuery = new URLSearchParams({
    select: '*',
    id: `eq.${session.participant_id}`,
    deleted_at: 'is.null',
    limit: '1',
  });
  const people = await readRows(env, 'participants', participantQuery.toString());
  const participant = people[0];
  if (!participant) return { participant: null };
  return { participant: ownProfile(participant) };
}

async function loginWithPassword(env, body) {
  const cleaned = cleanName(body.full_name);
  if (cleaned.error) return { body: { error: cleaned.error }, status: 400 };
  const password = String(body.password || '');
  if (!password) return { body: { error: 'اكتب كلمة السر.' }, status: 400 };

  const query = new URLSearchParams({
    select: '*',
    full_name: `eq.${cleaned.name}`,
    deleted_at: 'is.null',
    limit: '50',
  });
  let candidates = await readRows(env, 'participants', query.toString());
  if (!candidates.length) {
    const fallback = new URLSearchParams({ select: '*', deleted_at: 'is.null', limit: '200' });
    const wanted = cleaned.name.toLowerCase();
    candidates = (await readRows(env, 'participants', fallback.toString()))
      .filter((person) => String(person.full_name || '').trim().toLowerCase() === wanted);
  }

  for (const candidate of candidates) {
    if (!candidate.password_hash || !candidate.password_salt) continue;
    if (!await verifyPassword(password, candidate.password_salt, candidate.password_hash)) continue;
    const token = await issueSession(env, candidate.id);
    const update = new URLSearchParams({ id: `eq.${candidate.id}` });
    await writeRows(env, 'participants', 'PATCH', update.toString(), {
      last_seen_at: new Date().toISOString(),
    });
    return { body: { token, participant: ownProfile(candidate) }, status: 200 };
  }
  return { body: { error: 'الاسم أو كلمة السر غير صحيحة.' }, status: 400 };
}

// This endpoint intentionally implements only password login and session restore.
// Registration, recovery, profile changes and account deletion stay on Base44
// until their full data-preserving Supabase equivalents and UI cutover are ready.
export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => ({}));
    if (body.action === 'loginWithPassword') {
      const result = await loginWithPassword(env, body);
      return json(result.body, result.status);
    }
    if (body.action === 'restore') {
      return json(await restore(env, body.token));
    }
    return json({ error: 'هذا الإجراء لم يُنقل بعد.' }, 501);
  } catch (error) {
    console.error('Participant auth endpoint failed', error);
    return json({ error: 'خدمة تسجيل الدخول غير متاحة حاليًا.' }, 503);
  }
}
