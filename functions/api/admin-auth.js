import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../_shared/crypto.js';

const GROUPS = ['1A','1B','1C','2A','2B','2C','3A','3B','3C','4A','4B','4C'];
const OWNER_GROUP = '3B';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0' },
});
const params = (values) => new URLSearchParams(values).toString();
const list = (value) => Array.isArray(value) ? value : [];

function config(env) {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!url || !key) throw new Error('Supabase server environment is incomplete.');
  return { url, key };
}
async function db(env, table, method = 'GET', query = '', body) {
  const { url, key } = config(env);
  const response = await fetch(`${url}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    method,
    headers: {
      apikey: key, Authorization: `Bearer ${key}`, 'content-type': 'application/json',
      Prefer: 'return=representation',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const raw = await response.text();
    let upstream = {};
    try { upstream = JSON.parse(raw); } catch {}
    const detail = {
      status: response.status,
      code: String(upstream.code || ''),
      message: String(upstream.message || raw || '').slice(0, 220),
    };
    console.error('Supabase admin auth request failed', table, detail);
    const error = new Error(`Supabase request failed (${table}): ${response.status}`);
    error.upstream = detail;
    throw error;
  }
  if (response.status === 204) return [];
  const text = await response.text();
  return text ? JSON.parse(text) : [];
}
async function rows(env, table, query) { return list(await db(env, table, 'GET', query)); }
async function write(env, table, method, query, body) { return list(await db(env, table, method, query, body)); }

function requestInfo(request) {
  const h = request.headers;
  const ip = (h.get('cf-connecting-ip') || h.get('x-forwarded-for') || '').split(',')[0].trim();
  const ua = (h.get('user-agent') || '').slice(0, 300);
  const country = h.get('cf-ipcountry') || '';
  const city = h.get('cf-ipcity') || '';
  let device = 'كمبيوتر';
  if (/ipad|tablet/i.test(ua)) device = 'تابلت';
  else if (/iphone|android.*mobile|mobile/i.test(ua)) device = 'موبايل';
  return { ip, user_agent: ua, device, location: [city, country].filter(Boolean).join('، ') };
}
async function logLogin(env, admin, group, info, success, note) {
  await write(env, 'admin_login_logs', 'POST', '', {
    id: crypto.randomUUID(), admin_id: admin?.id || '', admin_username: admin?.username || '',
    group: group || admin?.group || '', at_iso: new Date().toISOString(),
    ip: info.ip, device: info.device, location: info.location, user_agent: info.user_agent,
    success: Boolean(success), note: note || '',
  });
}
async function audit(env, admin, action, details = '') {
  await write(env, 'admin_audit_logs', 'POST', '', {
    id: crypto.randomUUID(), admin_id: admin?.id || '', admin_username: admin?.username || '',
    action, record_ref: admin?.id || '', details, at_iso: new Date().toISOString(),
  });
}
async function seedIfNeeded(env) {
  const admins = await rows(env, 'admin_users', params({ select: 'id', limit: '1' }));
  if (admins.length) return true;
  const username = String(env.ADMIN_USERNAME || '').trim();
  const password = String(env.ADMIN_INITIAL_PASSWORD || '');
  if (!username || !password) return false;
  const { salt, hash } = await hashPassword(password);
  await write(env, 'admin_users', 'POST', '', {
    id: crypto.randomUUID(), username, group: OWNER_GROUP, password_hash: hash, salt,
    failed_attempts: 0, locked_until_ms: 0, must_change_password: true,
  });
  return true;
}
async function getAdmin(env, token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const hash = await sha256Hex(token);
  const session = (await rows(env, 'admin_sessions', params({
    select: 'id,admin_id,expires_at_ms', token_hash: `eq.${hash}`, limit: '1',
  })))[0];
  if (!session) return null;
  if (!(Number(session.expires_at_ms) > Date.now())) {
    await write(env, 'admin_sessions', 'DELETE', params({ id: `eq.${session.id}` }));
    return null;
  }
  const admin = (await rows(env, 'admin_users', params({
    select: '*', id: `eq.${session.admin_id}`, limit: '1',
  })))[0] || null;
  // Legacy admins without an explicit group must be assigned during migration;
  // never silently promote an unscoped account to the owner group.
  return admin && GROUPS.includes(String(admin.group || '')) ? admin : null;
}
async function createSession(env, adminId) {
  const token = randomToken(32);
  await write(env, 'admin_sessions', 'POST', '', {
    id: crypto.randomUUID(), admin_id: adminId, token_hash: await sha256Hex(token),
    expires_at_ms: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export async function onRequestPost({ request, env }) {
  let diagnosticStage = 'request';
  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action;
    if (action === 'status') {
      diagnosticStage = 'status_query';
      const admins = await rows(env, 'admin_users', params({ select: 'id', limit: '1' }));
      return json({ seeded: admins.length > 0, secrets_configured: Boolean(env.ADMIN_USERNAME && env.ADMIN_INITIAL_PASSWORD) });
    }
    if (action === 'login') {
      diagnosticStage = 'seed_admin_check';
      if (!await seedIfNeeded(env)) return json({ error: 'لم يتم إعداد بيانات المسؤول على السيرفر بعد.' }, 503);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const group = String(body.group || '').trim();
      const info = requestInfo(request);
      if (!username || !password) return json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' }, 401);
      if (!GROUPS.includes(group)) return json({ error: 'اختار المجموعة اللي أنت مسؤول عنها.' }, 400);
      diagnosticStage = 'admin_lookup';
      const admin = (await rows(env, 'admin_users', params({ select: '*', username: `eq.${username}`, limit: '1' })))[0];
      if (!admin) {
        await logLogin(env, { username }, group, info, false, 'اسم مستخدم غير معروف');
        return json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' }, 401);
      }
      const lockedUntil = Number(admin.locked_until_ms) || 0;
      if (lockedUntil > Date.now()) {
        const minutes = Math.ceil((lockedUntil - Date.now()) / 60000);
        await logLogin(env, admin, group, info, false, 'الحساب مقفول مؤقتًا');
        return json({ error: `تم قفل الدخول مؤقتًا بعد محاولات كثيرة. جرّب بعد ${minutes} دقيقة.` }, 429);
      }
      diagnosticStage = 'password_verify';
      if (!await verifyPassword(password, admin.salt, admin.password_hash)) {
        diagnosticStage = 'failed_login_rpc';
        const lockResponse = await fetch(`${config(env).url}/rest/v1/rpc/record_admin_failed_login`, {
          method: 'POST',
          headers: { apikey: config(env).key, 'content-type': 'application/json' },
          body: JSON.stringify({ p_admin_id: admin.id, p_now_ms: Date.now(), p_max_attempts: MAX_FAILED_ATTEMPTS, p_lock_window_ms: LOCK_WINDOW_MS }),
          signal: AbortSignal.timeout(8000),
        });
        if (!lockResponse.ok) throw new Error(`Atomic admin lockout update failed: ${lockResponse.status}`);
        const lockState = await lockResponse.json();
        diagnosticStage = 'failed_login_log';
        await logLogin(env, admin, group, info, false, 'كلمة مرور غير صحيحة');
        diagnosticStage = 'failed_login_audit';
        await audit(env, admin, 'login_failed', 'محاولة دخول فاشلة');
        if (Number(lockState?.locked_until_ms) > Date.now()) {
          return json({ error: 'تم قفل الدخول مؤقتًا بعد محاولات كثيرة. جرّب بعد 15 دقيقة.' }, 429);
        }
        return json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' }, 401);
      }
      const adminGroup = String(admin.group || '');
      if (!GROUPS.includes(adminGroup)) {
        await logLogin(env, admin, group, info, false, 'حساب المسؤول غير مرتبط بمجموعة');
        return json({ error: 'حساب المسؤول غير مرتبط بمجموعة. يلزم تعيين مجموعته قبل تسجيل الدخول.' }, 403);
      }
      if (adminGroup !== group) {
        await logLogin(env, admin, group, info, false, `محاولة دخول لمجموعة ${group}`);
        await audit(env, admin, 'login_failed', `محاولة دخول لمجموعة ${group}`);
        return json({ error: 'الحساب ده مش مسؤول المجموعة دي. اتأكد من اختيار مجموعتك الصح.' }, 401);
      }
      diagnosticStage = 'reset_failed_attempts';
      await write(env, 'admin_users', 'PATCH', params({ id: `eq.${admin.id}` }), {
        failed_attempts: 0, locked_until_ms: 0,
      });
      diagnosticStage = 'create_session';
      const token = await createSession(env, admin.id);
      diagnosticStage = 'success_login_log';
      await logLogin(env, admin, group, info, true, `تسجيل دخول ناجح — ${group}`);
      diagnosticStage = 'success_login_audit';
      await audit(env, admin, 'login', `تسجيل دخول ناجح — ${group}`);
      return json({ token, username: admin.username, group, must_change_password: admin.must_change_password === true });
    }
    if (action === 'me') {
      const admin = await getAdmin(env, body.token);
      return json({ admin: admin ? { username: admin.username, group: admin.group || '',
        must_change_password: admin.must_change_password === true } : null });
    }
    if (action === 'logout') {
      const admin = await getAdmin(env, body.token);
      if (admin) {
        await write(env, 'admin_sessions', 'DELETE', params({
          token_hash: `eq.${await sha256Hex(body.token)}`,
        }));
        await audit(env, admin, 'logout', 'تسجيل خروج');
      }
      return json({ ok: true });
    }

    if (action === 'passwordStatus') {
      const admin = await getAdmin(env, body.token);
      if (!admin) return json({ error: 'انتهت الجلسة، سجّل دخول من جديد.' }, 401);
      const history = await rows(env, 'admin_password_requests', params({ select: '*', admin_id: `eq.${admin.id}`, order: 'requested_at.desc', limit: '5' }));
      return json({ is_owner: admin.group === OWNER_GROUP, username: admin.username || '', requests: history.map(x => ({ id:x.id,status:x.status,new_username:x.new_username||'',password_change:x.password_change===true,requested_at:x.requested_at||'',decided_at:x.decided_at||'',decided_by:x.decided_by||'' })) });
    }
    if (action === 'passwordRequest') {
      const admin = await getAdmin(env, body.token);
      if (!admin) return json({ error: 'انتهت الجلسة، سجّل دخول من جديد.' }, 401);
      if (admin.group === OWNER_GROUP) return json({ error: 'حساب مسؤول 3B مش بيغيّر كلمة السر من هنا.' }, 400);
      const current=String(body.current_password||''), next=String(body.new_password||''), wanted=String(body.new_username||'').trim();
      if (!await verifyPassword(current,admin.salt,admin.password_hash)) return json({error:'كلمة المرور الحالية غير صحيحة.'},400);
      const usernameChanged=!!wanted&&wanted!==admin.username,passwordChanged=!!next;
      if(!usernameChanged&&!passwordChanged)return json({error:'غيّر اسم المستخدم أو كلمة السر الأول.'},400);
      if(usernameChanged){
        if(wanted.length<3||wanted.length>24||!/^[A-Za-z0-9._-]+$/.test(wanted))return json({error:'اسم المستخدم لازم يكون 3–24 حرفًا بالإنجليزي والأرقام والنقاط والشرطة فقط.'},400);
        const taken=(await rows(env,'admin_users',params({select:'id',username:`eq.${wanted}`,limit:'1'})))[0];
        if(taken&&taken.id!==admin.id)return json({error:'اسم المستخدم ده مستخدم بالفعل.'},400);
      }
      if(passwordChanged&&(next.length<6||next===current))return json({error:'كلمة المرور الجديدة لازم تكون 6 أحرف على الأقل وتختلف عن الحالية.'},400);
      const pending=(await rows(env,'admin_password_requests',params({select:'id',admin_id:`eq.${admin.id}`,status:'eq.pending',limit:'1'})))[0];
      if(pending)return json({error:'عندك طلب مستني موافقة مسؤول 3B بالفعل.'},409);
      const hashed=passwordChanged?await hashPassword(next):{salt:'',hash:''},at=new Date().toISOString();
      await db(env,'admin_password_requests','POST','',{id:crypto.randomUUID(),admin_id:admin.id,admin_username:admin.username,group:admin.group||'',status:'pending',new_username:usernameChanged?wanted:'',password_change:passwordChanged,password_hash:hashed.hash,salt:hashed.salt,requested_at:at,decided_at:'',decided_by:''});
      await audit(env,admin,'password_change_requested',admin.id,'طلب تغيير بيانات الدخول');
      return json({requested:true,requested_at:at});
    }
    if (action === 'passwordRequests') {
      const admin=await getAdmin(env,body.token);
      if(!admin)return json({error:'انتهت الجلسة، سجّل دخول من جديد.'},401);
      if(admin.group!==OWNER_GROUP)return json({error:'الموافقة على طلبات بيانات الدخول لمسؤول 3B فقط.'},403);
      const all=await rows(env,'admin_password_requests',params({select:'*',order:'requested_at.desc',limit:'100'}));
      const map=x=>({id:x.id,username:x.admin_username||'',group:x.group||'',new_username:x.new_username||'',password_change:x.password_change===true,status:x.status,requested_at:x.requested_at||'',decided_at:x.decided_at||'',decided_by:x.decided_by||''});
      return json({pending:all.filter(x=>x.status==='pending').map(map),decided:all.filter(x=>x.status!=='pending').slice(0,20).map(map)});
    }
    if (action === 'passwordDecision') {
      const admin=await getAdmin(env,body.token);
      if(!admin)return json({error:'انتهت الجلسة، سجّل دخول من جديد.'},401);
      if(admin.group!==OWNER_GROUP)return json({error:'الموافقة لمسؤول 3B فقط.'},403);
      const req=(await rows(env,'admin_password_requests',params({select:'*',id:`eq.${String(body.request_id||'')}`,limit:'1'})))[0];
      if(!req)return json({error:'الطلب مش موجود.'},404);
      if(req.status!=='pending')return json({error:'الطلب ده اتحسم بالفعل.'},400);
      const approve=body.approve===true;
      if(approve){
        const updates={failed_attempts:0,locked_until_ms:0};
        if(req.new_username){
          const taken=(await rows(env,'admin_users',params({select:'id',username:`eq.${req.new_username}`,limit:'1'})))[0];
          if(taken&&taken.id!==req.admin_id)return json({error:'اسم المستخدم الجديد محجوز لحساب تاني.'},400);
          updates.username=req.new_username;
        }
        if(req.password_change&&req.password_hash){updates.password_hash=req.password_hash;updates.salt=req.salt;}
        await db(env,'admin_users','PATCH',params({id:`eq.${req.admin_id}`}),updates);
        if(req.password_change)await db(env,'admin_sessions','DELETE',params({admin_id:`eq.${req.admin_id}`}));
      }
      const at=new Date().toISOString();
      await db(env,'admin_password_requests','PATCH',params({id:`eq.${req.id}`}),{status:approve?'approved':'rejected',decided_at:at,decided_by:admin.username||'',password_hash:'',salt:''});
      await audit(env,admin,approve?'password_change_approved':'password_change_rejected',req.admin_id,approve?'موافقة على طلب بيانات الدخول':'رفض طلب بيانات الدخول');
      return json({ok:true,status:approve?'approved':'rejected',decided_at:at});
    }
    if (action === 'loginLog') {
      const admin=await getAdmin(env,body.token);
      if(!admin)return json({error:'انتهت الجلسة، سجّل دخول من جديد.'},401);
      const logs=await rows(env,'admin_login_logs',params({select:'*',admin_id:`eq.${admin.id}`,order:'at_iso.desc',limit:'200'}));
      const last=logs.find(x=>x.success===true)||null;
      return json({admins:[{id:admin.id,username:admin.username||'',group:admin.group||'',last_login_at:last?.at_iso||'',last_device:last?.device||'',last_location:last?.location||''}],entries:logs.slice(0,60).map(x=>({id:x.id,username:x.admin_username||'',group:x.group||'',success:x.success===true,at_iso:x.at_iso||'',device:x.device||'',location:x.location||'',note:x.note||''}))});
    }
    return json({ error: 'طلب غير معروف.' }, 400);
  } catch (error) {
    console.error('Admin auth endpoint failed', { stage: diagnosticStage, name: error?.name || 'Error', message: String(error?.message || error).slice(0, 300) });
    return json({
      error: `خدمة حسابات الأدمن غير متاحة حاليًا. (AUTH_${diagnosticStage.toUpperCase()})`,
      diagnostic_code: `AUTH_${diagnosticStage.toUpperCase()}`,
      diagnostic_info: error?.upstream || null,
    }, 503);
  }
}
