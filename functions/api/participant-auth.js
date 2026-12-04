import { hashPassword, randomPersonalCode, randomRecoveryCode, randomToken, sha256Hex, verifyPassword } from '../_shared/crypto.js';

const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0' },
});

function cleanName(raw) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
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
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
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
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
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


const GROUPS = ['1A','1B','1C','2A','2B','2C','3A','3B','3C','4A','4B','4C'];
async function authenticatedParticipant(env, token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const hash = await sha256Hex(token);
  const sq = new URLSearchParams({select:'id,participant_id,expires_at_ms',token_hash:`eq.${hash}`,limit:'1'});
  const session = (await readRows(env,'participant_sessions',sq.toString()))[0];
  if (!session || !(Number(session.expires_at_ms)>Date.now())) return null;
  const pq = new URLSearchParams({select:'*',id:`eq.${session.participant_id}`,deleted_at:'is.null',limit:'1'});
  return (await readRows(env,'participants',pq.toString()))[0] || null;
}
async function updateProfile(env, body) {
  const p=await authenticatedParticipant(env,body.token);
  if(!p)return {body:{error:'انتهت الجلسة، سجّل بياناتك من جديد.'},status:401};
  const n=cleanName(body.full_name);
  if(n.error)return {body:{error:n.error},status:400};
  const gender=String(body.gender||'');
  if(!['male','female'].includes(gender))return {body:{error:'اختر النوع أولاً.'},status:400};
  const group=String(body.group||'').trim().toUpperCase();
  if(!GROUPS.includes(group))return {body:{error:'اختر مجموعتك أولاً.'},status:400};
  const photo=String(body.photo_url||'').trim();
  if(photo && (!/^https?:\/\/[^\s]+$/i.test(photo)||photo.length>600))return {body:{error:'رابط الصورة غير صالح.'},status:400};
  const check=new URLSearchParams({select:'id,full_name',deleted_at:'is.null',limit:'500'});
  const people=await readRows(env,'participants',check.toString());
  if(people.some(x=>x.id!==p.id&&String(x.full_name||'').trim().replace(/\s+/g,' ').toLowerCase()===n.name.toLowerCase()))
    return {body:{error:'الاسم ده مستخدم في حساب تاني، اختار اسم مختلف.'},status:409};
  const q=new URLSearchParams({id:`eq.${p.id}`});
  const updated=(await writeRows(env,'participants','PATCH',q.toString(),{full_name:n.name,gender,group,photo_url:photo,updated_date:new Date().toISOString(),last_seen_at:new Date().toISOString()}))[0]||p;
  // Keep the active session valid after a profile edit. The client retains this
  // token; deleting its session here silently logs the participant out.
  return {body:{participant:ownProfile(updated)},status:200};
}
async function logoutParticipant(env, body) {
  const token = String(body.token || '');
  const p = await authenticatedParticipant(env, token);
  if (!p) return { body: { ok: true }, status: 200 };
  const tokenHash = await sha256Hex(token);
  const query = new URLSearchParams({ token_hash: `eq.${tokenHash}` });
  await writeRows(env, 'participant_sessions', 'DELETE', query.toString(), {});
  return { body: { ok: true }, status: 200 };
}

async function deleteAccount(env, body) {
  const p=await authenticatedParticipant(env,body.token);
  if(!p)return {body:{error:'انتهت الجلسة، سجّل بياناتك من جديد.'},status:401};
  const rq=new URLSearchParams({participant_id:`eq.${p.id}`});
  const sq=new URLSearchParams({participant_id:`eq.${p.id}`});
  await writeRows(env,'reservations','DELETE',rq.toString(),{});
  await writeRows(env,'participant_sessions','DELETE',sq.toString(),{});
  const pq=new URLSearchParams({id:`eq.${p.id}`});
  await writeRows(env,'participants','DELETE',pq.toString(),{});
  return {body:{deleted:true},status:200};
}


function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
}

async function allowParticipantAuthAttempt(env, request, action) {
  const ip=String(request.headers.get('cf-connecting-ip')||'unknown').slice(0,80);
  const keyHash=await sha256Hex(`${action}:${ip}`);
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key=String(env.SUPABASE_SERVICE_ROLE_KEY||'');
  const response=await fetch(`${base}/rest/v1/rpc/consume_participant_auth_attempt`,{
    method:'POST',
    headers:{apikey:key,Authorization:`Bearer ${key}`,'content-type':'application/json'},
    body:JSON.stringify({
      p_key_hash:keyHash,
      p_now_ms:Date.now(),
      p_window_ms:900000,
      p_max_attempts:action==='recover'?8:action==='register'?10:25,
    }),
    signal:AbortSignal.timeout(8000),
  });
  if(!response.ok)throw new Error(`Participant auth rate-limit RPC failed: ${response.status}`);
  const result=await response.json();
  return result?.allowed===true;
}

async function registerParticipant(env, body) {
  const name=cleanName(body.full_name);
  if(name.error)return {body:{error:name.error},status:400};
  const gender=String(body.gender||'');
  if(!['male','female'].includes(gender))return {body:{error:'اختر النوع أولاً.'},status:400};
  const group=String(body.group||'').trim().toUpperCase();
  if(!GROUPS.includes(group))return {body:{error:'اختر مجموعتك أولاً.'},status:400};
  const settingsQ=new URLSearchParams({select:'*',group:`eq.${group}`,limit:'1'});
  const setting=(await readRows(env,'group_settings',settingsQ.toString()))[0];
  if(setting && setting.registration_open===false)return {body:{error:`التسجيل في جروب ${group} مقفول حاليًا. كلّم مسؤول جروبك لو محتاج حساب.`},status:403};
  const expected=normalizeCode(setting?.join_code);
  if(expected && normalizeCode(body.group_code)!==expected)
    return {body:{error:body.group_code?'كود دخول الجروب غير صحيح. راجع الكود مع مسؤول جروبك.':`اكتب كود دخول جروب ${group} اللي خدته من المسؤول.`},status:body.group_code?403:400};
  const photo=String(body.photo_url||'').trim();
  if(photo && (!/^https?:\/\/[^\s]+$/i.test(photo)||photo.length>600))return {body:{error:'رابط الصورة غير صالح.'},status:400};
  const password=body.password==null||body.password===''?'':String(body.password);
  if(password.length>64 || (password && password.length<4))return {body:{error:password.length<4?'كلمة السر قصيرة، اكتب 4 حروف على الأقل.':'كلمة السر طويلة جدًا.'},status:400};
  const peopleQ=new URLSearchParams({select:'id,full_name',deleted_at:'is.null',limit:'1000'});
  const people=await readRows(env,'participants',peopleQ.toString());
  if(people.some(p=>String(p.full_name||'').trim().replace(/\s+/g,' ').toLowerCase()===name.name.toLowerCase()))
    return {body:{error:'الاسم ده مسجل بالفعل. لو ده حسابك، ادخل بكود الاستعادة أو كلمة السر بدل ما تعمل تسجيل جديد.'},status:409};
  const recoveryCode=randomRecoveryCode(), personalCode=randomPersonalCode();
  const participant={
    id:crypto.randomUUID(),full_name:name.name,gender,group,photo_url:photo,
    personal_code:personalCode,recovery_code:recoveryCode,
    created_date:new Date().toISOString(),updated_date:new Date().toISOString(),last_seen_at:new Date().toISOString()
  };
  if(password){const hashed=await hashPassword(password);participant.password_salt=hashed.salt;participant.password_hash=hashed.hash;}
  const created=(await writeRows(env,'participants','POST','',participant))[0];
  const token=randomToken(32);
  await writeRows(env,'participant_sessions','POST','',{
    id:crypto.randomUUID(),participant_id:created.id,token_hash:await sha256Hex(token),
    recovery_code_hash:await sha256Hex(normalizeCode(recoveryCode)),expires_at_ms:Date.now()+SESSION_TTL_MS
  });
  return {body:{token,recovery_code:recoveryCode,participant:ownProfile({...created,recovery_code:recoveryCode,personal_code:personalCode})},status:200};
}

async function recoverAccount(env, body) {
  const code=normalizeCode(body.recovery_code);
  if(code.length<6)return {body:{error:'كود الاستعادة غير صحيح.'},status:400};
  const hash=await sha256Hex(code);
  const q=new URLSearchParams({select:'id,participant_id,expires_at_ms',recovery_code_hash:`eq.${hash}`,limit:'1'});
  const session=(await readRows(env,'participant_sessions',q.toString()))[0];
  if(!session || !(Number(session.expires_at_ms)>Date.now()))return {body:{error:'كود الاستعادة غير صحيح أو انتهت صلاحيته.'},status:400};
  const pq=new URLSearchParams({select:'*',id:`eq.${session.participant_id}`,deleted_at:'is.null',limit:'1'});
  const participant=(await readRows(env,'participants',pq.toString()))[0];
  if(!participant)return {body:{error:'كود الاستعادة غير صحيح.'},status:400};
  // Rotate the recovery code and create the new session in one database
  // transaction. A failed request cannot strand the participant between steps.
  const nextRecoveryCode = randomRecoveryCode();
  const token = randomToken(32);
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  const rpc = await fetch(`${base}/rest/v1/rpc/participant_recover`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      p_recovery_hash: hash,
      p_new_recovery_code: nextRecoveryCode,
      p_new_recovery_hash: await sha256Hex(normalizeCode(nextRecoveryCode)),
      p_new_token_hash: await sha256Hex(token),
      p_expires_at_ms: Date.now() + SESSION_TTL_MS,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!rpc.ok) throw new Error(`Participant recovery RPC failed: ${rpc.status}`);
  const result = await rpc.json();
  if (!result?.ok || !result?.participant) return {body:{error:'كود الاستعادة غير صحيح أو تم استخدامه.'},status:400};
  return {body:{token,participant:ownProfile(result.participant)},status:200};
}
async function rotateRecovery(env, body) {
  const participant=await authenticatedParticipant(env,body.token);
  if(!participant)return {body:{error:'انتهت الجلسة، سجّل بياناتك من جديد.'},status:401};
  const code=randomRecoveryCode();
  const tokenHash=await sha256Hex(body.token);
  const base=String(env.SUPABASE_URL||'').replace(/\/+$/,'');
  const key=String(env.SUPABASE_SERVICE_ROLE_KEY||'');
  const response=await fetch(`${base}/rest/v1/rpc/participant_rotate_recovery`,{
    method:'POST',
    headers:{apikey:key,Authorization:`Bearer ${key}`,'content-type':'application/json'},
    body:JSON.stringify({
      p_participant_id:participant.id,
      p_token_hash:tokenHash,
      p_new_recovery_code:code,
      p_new_recovery_hash:await sha256Hex(normalizeCode(code)),
    }),
    signal:AbortSignal.timeout(10000),
  });
  if(!response.ok)throw new Error(`Participant recovery rotation RPC failed: ${response.status}`);
  const result=await response.json();
  if(result!==true)return {body:{error:'انتهت الجلسة، سجّل بياناتك من جديد.'},status:401};
  return {body:{recovery_code:code},status:200};
}

async function issueSession(env, participantId, recoveryCode = '') {
  const token = randomToken(32);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const session = {
    id: crypto.randomUUID(),
    participant_id: participantId,
    token_hash: await sha256Hex(token),
    expires_at_ms: expiresAt,
  };
  if (recoveryCode) session.recovery_code_hash = await sha256Hex(normalizeCode(recoveryCode));
  await writeRows(env, 'participant_sessions', 'POST', '', session);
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

// Password login, session restore, profile updates and account deletion run on Supabase.
export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => ({}));
    if (['register','recover','loginWithPassword'].includes(body.action)) {
      const allowed=await allowParticipantAuthAttempt(env,request,body.action);
      if(!allowed)return json({error:'محاولات كتير في وقت قصير. استنى شوية وجرب تاني.'},429);
    }
    if (body.action === 'register') { const result=await registerParticipant(env,body); return json(result.body,result.status); }
    if (body.action === 'recover') { const result=await recoverAccount(env,body); return json(result.body,result.status); }
    if (body.action === 'rotateRecovery') { const result=await rotateRecovery(env,body); return json(result.body,result.status); }
    if (body.action === 'loginWithPassword') {
      const result = await loginWithPassword(env, body);
      return json(result.body, result.status);
    }
    if (body.action === 'restore') {
      return json(await restore(env, body.token));
    }
    if (body.action === 'updateProfile') {
      const result = await updateProfile(env, body); return json(result.body, result.status);
    }
    if (body.action === 'logout') { const result = await logoutParticipant(env, body); return json(result.body, result.status); }
    if (body.action === 'deleteAccount') {
      const result = await deleteAccount(env, body); return json(result.body, result.status);
    }
    return json({ error: 'هذا الإجراء لم يُنقل بعد.' }, 501);
  } catch (error) {
    console.error('Participant auth endpoint failed', error);
    return json({ error: 'خدمة تسجيل الدخول غير متاحة حاليًا.' }, 503);
  }
}
