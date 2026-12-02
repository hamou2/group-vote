const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export async function onRequestPost({ request, env }) {
  try {
    const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
    const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
    if (!url || !key) {
      return json({ ok: false, code: 'unavailable', message: 'خدمة الحجز غير مُعدة على السيرفر.' }, 503);
    }

    const body = await request.json().catch(() => null);
    const token = typeof body?.token === 'string' ? body.token : '';
    const pollId = typeof body?.poll_id === 'string' ? body.poll_id : '';
    const departmentId = typeof body?.department_id === 'string' ? body.department_id : '';
    if (token.length < 20 || !pollId || !departmentId) {
      return json({ ok: false, code: 'invalid', message: 'طلب غير صالح.' }, 400);
    }

    const response = await fetch(`${url}/rest/v1/rpc/participant_reserve`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        p_token: token,
        p_poll_id: pollId,
        p_department_id: departmentId,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const raw = await response.text();
    let result;
    try { result = raw ? JSON.parse(raw) : null; } catch { result = null; }
    if (!response.ok) {
      console.error('Supabase reservation RPC failed', response.status, raw.slice(0, 300));
      return json({ ok: false, code: 'unavailable', message: 'خدمة الحجز مش متاحة دلوقتي، جرّب تاني.' }, 502);
    }
    const row = Array.isArray(result) ? result[0] : result;
    if (!row || typeof row !== 'object') {
      return json({ ok: false, code: 'unavailable', message: 'استجابة الحجز غير مفهومة.' }, 502);
    }
    const status = row.code === 'unauthorized' ? 401 : row.code === 'full' ? 409 : 200;
    return json(row, status);
  } catch (error) {
    console.error('Reservation endpoint failed', error);
    return json({ ok: false, code: 'unavailable', message: 'حصل خطأ أثناء الحجز، جرّب تاني.' }, 502);
  }
}
