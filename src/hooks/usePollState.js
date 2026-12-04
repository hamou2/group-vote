import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { api } from '@/lib/api';

// كل حجز بيبعت حدث لحظي، فبدل طلب لكل حدث بنلمّهم في طلب واحد كل شوية.
const EVENT_DEBOUNCE_MS = 900;
const MIN_GAP_MS = 4000;
const FALLBACK_MS = 12000;
// بعد معاد الفتح/الإغلاق بنطلب تحديث فورًا (بعد لحظة صغيرة) عشان الحالة تتغير أوتوماتيك.
const BOUNDARY_DELAY_MS = 1200;

export default function usePollState(pollId) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const pollIdRef = useRef(pollId);
  pollIdRef.current = pollId;
  const seqRef = useRef(0);
  const lastRunRef = useRef(0);
  const timerRef = useRef(null);

  const refresh = useCallback(async () => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    lastRunRef.current = Date.now();
    try {
      const current = pollIdRef.current;
      const data = await api.pollState(current ? { poll_id: current } : {});
      // رد قديم وصل بعد رد أحدث: بنتجاهله عشان الأرقام ما ترجعش لورا.
      if (seq !== seqRef.current) return;
      if (data && data.current !== undefined) {
        setState(data);
        setOffline(false);
      } else {
        // خطأ مؤقت (زحمة على السيرفر أو شبكة): آخر بيانات صح تفضل على الشاشة.
        setOffline(true);
      }
    } catch (error) {
      if (seq === seqRef.current) setOffline(true);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  // تحديث هادي: بيجمّع الأحداث، ومش بيبعت طلب جديد قبل ما يعدي الحد الأدنى.
  const refreshSoon = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const wait = Math.max(EVENT_DEBOUNCE_MS, MIN_GAP_MS - (Date.now() - lastRunRef.current));
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      refresh();
    }, wait);
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [refresh, pollId]);

  useEffect(() => {
    if (!supabase) return undefined;
    const channel = supabase
      .channel('poll-state-changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'poll_change_events' }, refreshSoon)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [refreshSoon]);

  useEffect(() => {
    const interval = setInterval(refreshSoon, FALLBACK_MS);
    return () => {
      clearInterval(interval);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [refreshSoon]);

  // الفتح والإغلاق الأوتوماتيك: طلب تحديث في نفس لحظة بداية التصويت ونهايته.
  const startAt = state && state.current ? state.current.start_at : '';
  const endAt = state && state.current ? state.current.end_at : '';
  const serverTime = state ? state.server_time : '';
  useEffect(() => {
    if (!startAt || !endAt) return undefined;
    const offset = serverTime ? Date.parse(serverTime) - Date.now() : 0;
    const next = [startAt, endAt]
      .map((iso) => Date.parse(iso))
      .filter((time) => Number.isFinite(time) && time - offset > Date.now())
      .sort((a, b) => a - b)[0];
    if (next === undefined) return undefined;
    const delay = Math.min(Math.max(0, next - offset - Date.now()) + BOUNDARY_DELAY_MS, 2000000000);
    const timer = setTimeout(refresh, delay);
    return () => clearTimeout(timer);
  }, [startAt, endAt, serverTime, refresh]);

  return { state, loading, offline, refresh };
}