import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { secrets } from 'base44:runtime';
import { cachedEntities } from '../../shared/cache.ts';
import { requireParticipant } from '../../shared/participantAuth.ts';

function asArray(result) {
  if (!result) return [];
  return Array.isArray(result) ? result : result.items || [];
}

const MIN_RETRY_GAP_MS = 1200;
const lastAttempts = new Map();

function tooFast(participantId, nowMs) {
  const previous = lastAttempts.get(participantId) || 0;
  if (nowMs - previous < MIN_RETRY_GAP_MS) return true;
  if (lastAttempts.size > 500) lastAttempts.clear();
  lastAttempts.set(participantId, nowMs);
  return false;
}

function readSecret(name) {
  try {
    return secrets.get(name) || '';
  } catch (error) {
    return '';
  }
}

// Supabase is the only writer for participant reservations now: the RPC
// participant_reserve validates the session token, the poll, the department and
// the seat count atomically. Nothing here inserts, updates or deletes a
// Reservation (or the poll counters), so a failed RPC can never leave a second
// booking behind on Base44.
async function reserveViaSupabase(token, pollId, departmentId) {
  const url = String(readSecret('SUPABASE_URL') || '').replace(/\/+$/, '');
  const key = String(readSecret('SUPABASE_SERVICE_ROLE_KEY') || '');
  if (!url || !key) return { ok: false, reason: 'not_configured' };

  const response = await fetch(`${url}/rest/v1/rpc/participant_reserve`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_token: token,
      p_poll_id: pollId,
      p_department_id: departmentId,
    }),
    signal: AbortSignal.timeout(10000),
  });

  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch (error) {
    payload = null;
  }

  if (!response.ok) {
    return {
      ok: false,
      reason: `http_${response.status}`,
      detail: (payload && (payload.message || payload.hint || payload.details)) || text.slice(0, 200),
    };
  }
  return { ok: true, payload };
}

function defaultMessage(code, departmentName, completed) {
  switch (code) {
    case 'changed':
      return `تم تغيير قسمك إلى ${departmentName}.`;
    case 'already_reserved':
      return `أنت حجزت بالفعل قسم ${departmentName}.`;
    case 'full':
      return 'القسم اتملى، شوف غيره.';
    case 'closed':
    case 'completed':
      return 'انتهى وقت التصويت.';
    case 'not_started':
      return 'التصويت لم يبدأ بعد.';
    case 'unauthorized':
      return 'انتهت الجلسة، سجّل بياناتك من جديد.';
    case 'reserved':
      return completed ? 'تم الانتهاء من التصويت.' : 'تم حجز قسمك بنجاح!';
    default:
      return 'تعذّر إتمام الحجز، جرّب تاني.';
  }
}

function statusForCode(code) {
  if (code === 'full') return 409;
  if (code === 'unauthorized') return 401;
  if (code === 'error') return 502;
  return 200;
}

// The RPC's own result is passed through as-is; anything it leaves out is filled
// from what we already know so the UI keeps receiving the same shape.
function toReservationResult(payload, departmentName) {
  const row = (Array.isArray(payload) ? payload[0] : payload) || {};
  const code = typeof row.code === 'string' && row.code ? row.code : '';
  const completed = row.completed === true;
  const ok = row.ok === true || (!code && !row.error && row.ok !== false);
  const resolvedCode = code || (ok ? 'reserved' : 'error');
  const resolvedName = row.department_name || departmentName || '';
  const body = {
    ok: ok && resolvedCode !== 'error',
    code: resolvedCode,
    department_name: resolvedName,
    sequence: Number(row.sequence) || 0,
    completed,
    status: row.status || (completed ? 'completed' : 'active'),
    message: row.message || defaultMessage(resolvedCode, resolvedName, completed),
  };
  if (row.reserved_at) body.reserved_at = row.reserved_at;
  return { body, status: statusForCode(resolvedCode) };
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const services = base44.asServiceRole.entities;

    const token = String(body.token || '');
    const participant = await requireParticipant(services, token);
    if (!participant) {
      return Response.json(
        { ok: false, code: 'unauthorized', message: 'انتهت الجلسة، سجّل بياناتك من جديد.' },
        { status: 401 }
      );
    }

    const pollId = String(body.poll_id || '');
    const departmentId = String(body.department_id || '');
    if (!pollId || !departmentId) {
      return Response.json({ ok: false, code: 'invalid', message: 'طلب غير صالح.' }, { status: 400 });
    }

    const nowMs = Date.now();
    if (tooFast(participant.id, nowMs)) {
      return Response.json(
        { ok: false, code: 'too_fast', message: 'استنى لحظة قبل ما تحاول تاني.' },
        { status: 429 }
      );
    }

    // The poll and its departments change rarely, so caching them keeps a burst
    // of voters from each paying for the same reads.
    const reads = cachedEntities(services, 30000, ['Poll', 'Department']);
    const poll = await reads.Poll
      .get(pollId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!poll || poll.status === 'draft') {
      return Response.json(
        { ok: false, code: 'no_poll', message: 'مفيش تصويت متاح حاليًا.' },
        { status: 400 }
      );
    }

    // Every poll belongs to one group: only that group's participants vote in it.
    const pollGroup = String(poll.group || '');
    if (pollGroup && String(participant.group || '') !== pollGroup) {
      return Response.json(
        { ok: false, code: 'private_poll', message: 'التصويت ده خاص بمجموعة تانية.' },
        { status: 403 }
      );
    }

    const departments = asArray(await reads.Department.filter({ poll_id: pollId }, { limit: 100 }));
    const department = departments.find((d) => d.id === departmentId);
    if (!department) {
      return Response.json({ ok: false, code: 'invalid', message: 'القسم غير موجود.' }, { status: 400 });
    }

    const start = Date.parse(poll.start_at);
    const end = Date.parse(poll.end_at);
    if (poll.status === 'closed' || poll.completed_at) {
      return Response.json(
        { ok: false, code: 'closed', message: 'انتهى وقت التصويت.' },
        { status: 400 }
      );
    }
    if (Number.isFinite(end) && nowMs >= end) {
      return Response.json(
        { ok: false, code: 'closed', message: 'انتهى وقت التصويت.' },
        { status: 400 }
      );
    }
    if (Number.isFinite(start) && nowMs < start) {
      return Response.json(
        { ok: false, code: 'not_started', message: 'التصويت لم يبدأ بعد.' },
        { status: 400 }
      );
    }

    const rpc = await reserveViaSupabase(token, pollId, department.id);
    if (!rpc.ok) {
      console.warn('participant_reserve rpc failed:', rpc.reason, rpc.detail || '');
      return Response.json(
        {
          ok: false,
          code: 'unavailable',
          message: 'خدمة الحجز مش متاحة دلوقتي، جرّب تاني بعد شوية.',
        },
        { status: 502 }
      );
    }

    const result = toReservationResult(rpc.payload, department.name);
    return Response.json(result.body, { status: result.status });
  } catch (error) {
    return Response.json({ ok: false, code: 'error', message: error.message }, { status: 500 });
  }
}