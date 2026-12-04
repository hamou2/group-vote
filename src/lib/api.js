const ADMIN_TOKEN_KEY = 'g3b_admin_token';
export const PARTICIPANT_TOKEN_KEY = 'g3b_participant_token';

export function getAdminToken() {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch (error) {
    return '';
  }
}

export function setAdminToken(token) {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch (error) {
    /* storage unavailable */
  }
}

function readParticipantToken() {
  try {
    return localStorage.getItem(PARTICIPANT_TOKEN_KEY) || '';
  } catch (error) {
    return '';
  }
}

async function callCloudflare(path, payload) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await response.json().catch(() => ({}));
    return { ...data, http_status: response.status };
  } catch (error) {
    return { error: 'الاتصال بالخدمة غير متاح حاليًا.', http_status: 503 };
  }
}

export async function uploadParticipantPhoto(file) {
  const form = new FormData();
  form.append('file', file);
  form.append('token', readParticipantToken());
  try {
    const response = await fetch('/api/participant-photo', { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    return { ...data, http_status: response.status };
  } catch (error) {
    return { error: 'الاتصال بخدمة الصور غير متاح حاليًا.', http_status: 503 };
  }
}

export const api = {
  pollState: (params) =>
    callCloudflare('/api/poll-state', { ...(params || {}), participant_token: readParticipantToken(), admin_token: getAdminToken() }),
  participant: (action, payload) =>
    callCloudflare('/api/participant-auth', { ...(payload || {}), action }),
  reserve: async (payload) => {
    try {
      const response = await fetch('/api/reserve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload || {}),
      });
      const data = await response.json().catch(() => ({}));
      return { ...data, http_status: response.status };
    } catch (error) {
      return {
        ok: false,
        code: 'unavailable',
        message: 'الاتصال بخدمة الحجز غير متاح حاليًا.',
      };
    }
  },
  adminAuth: (action, payload) =>
    callCloudflare('/api/admin-auth', { ...(payload || {}), action, token: getAdminToken() }),
  adminPolls: (action, payload) =>
    callCloudflare('/api/admin-polls', { ...(payload || {}), action, token: getAdminToken() }),
  adminData: (action, payload) =>
    callCloudflare('/api/admin-data', { ...(payload || {}), action, token: getAdminToken() }),
  roster: (action, payload) =>
    callCloudflare('/api/roster', { ...(payload || {}), action, token: getAdminToken() }),
  rosterGenerate: (payload) =>
    callCloudflare('/api/roster-generate', { ...(payload || {}), token: getAdminToken() }),
};