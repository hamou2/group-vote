import { base44 } from '@/api/base44Client';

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

// When many people use the app at the same moment the server may ask us to wait
// a few seconds instead of failing. Waiting and retrying keeps it invisible.
function retryDelay(error) {
  const status = error && error.response && error.response.status;
  if (status !== 429) return 0;
  const data = error.response.data;
  const text = data && typeof data.error === 'string' ? data.error : '';
  if (!/rate limit/i.test(text)) return 0;
  const match = text.match(/retry after (\d+)/i);
  return match ? (Number(match[1]) + 1) * 1000 : 4000;
}

async function invoke(name, payload, attempt = 0) {
  try {
    const response = await base44.functions.invoke(name, payload || {});
    return response.data || {};
  } catch (error) {
    const delay = retryDelay(error);
    if (delay && attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      return invoke(name, payload, attempt + 1);
    }
    const data = error && error.response && error.response.data;
    const status = error && error.response && error.response.status;
    if (status === 402) {
      return {
        error:
          'الخدمة متوقفة مؤقتًا: تم استهلاك حد الاستخدام الشهري للمنصة، والسيرفر مش بيقبل طلبات حاليًا. لازم ترقية الخطة أو الانتظار لحد التجديد.',
        http_status: 402,
        quota: true,
      };
    }
    if (data && typeof data === 'object') {
      return { ...data, http_status: status };
    }
    throw error;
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

export const api = {
  pollState: (params) =>
    callCloudflare('/api/poll-state', { ...(params || {}), participant_token: readParticipantToken(), admin_token: getAdminToken() }),
  participant: (action, payload) =>
    ['restore', 'loginWithPassword', 'updateProfile', 'deleteAccount', 'recover', 'rotateRecovery', 'register', 'logout'].includes(action)
      ? callCloudflare('/api/participant-auth', { ...(payload || {}), action })
      : invoke('participantAuth', { ...(payload || {}), action }),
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
    ['list', 'trash', 'get', 'create', 'saveSettings', 'suggest', 'savePeople', 'saveSchedule', 'validate', 'setStatus', 'logExport', 'parseWishes', 'delete', 'restore', 'purge'].includes(action)
      ? callCloudflare('/api/roster', { ...(payload || {}), action, token: getAdminToken() })
      : invoke('rosterAdmin', { ...(payload || {}), action, token: getAdminToken() }),
  rosterGenerate: (payload) =>
    callCloudflare('/api/roster-generate', { ...(payload || {}), token: getAdminToken() }),
};