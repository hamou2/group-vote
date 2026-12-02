const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
    },
  });

// Safe deployment diagnostic: never returns keys, tokens, or database rows.
export async function onRequestGet({ env }) {
  const url = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!url || !key) {
    return json({
      ok: false,
      code: 'missing_environment',
      message: 'Supabase server environment is incomplete.',
      checks: { url: Boolean(url), service_role_key: Boolean(key) },
    }, 503);
  }

  try {
    const response = await fetch(
      `${url}/rest/v1/participant_sessions?select=id&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 250);
      console.error('Supabase health check failed', response.status, detail);
      return json({
        ok: false,
        code: 'supabase_unavailable',
        message: 'Cloudflare reached Supabase, but the server credential or participant_sessions table was rejected.',
        http_status: response.status,
      }, 502);
    }

    return json({
      ok: true,
      code: 'connected',
      message: 'Cloudflare Pages can securely reach Supabase.',
    });
  } catch (error) {
    console.error('Supabase health check request failed', error);
    return json({
      ok: false,
      code: 'connection_failed',
      message: 'Cloudflare could not connect to Supabase.',
    }, 502);
  }
}
