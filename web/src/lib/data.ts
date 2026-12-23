'use client';
import { type ApiError, type Club, type EventDetail, type EventOut, makeApi, type Me, newKey } from '@cleo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR, { mutate, type SWRResponse } from 'swr';

export const api = makeApi({ base: '/api' });

/** Read something. Every screen's reads go through here, so they all refresh together. */
export function useApi<T>(path: string | null | false): SWRResponse<T, ApiError> {
  return useSWR<T, ApiError>(path || null, api.get, {
    keepPreviousData: false,
    shouldRetryOnError: (e: ApiError) => e.offline || e.status >= 500,
    errorRetryInterval: 4000,
  });
}
export const refresh = () => mutate(() => true);

export const useMe = () => useApi<Me>('/me');
export const useEvent = (id: number) => useApi<EventDetail>(`/events/${id}`);
export const useClub = (id: number) => useApi<Club>(`/clubs/${id}`);

const KEY = 'cleo.event';
/** The event the dock points at: the last one opened, or whichever is on now. */
export function useCurrentEvent(): EventOut | undefined {
  const { data } = useApi<EventOut[]>('/events');
  const [saved, setSaved] = useState(0);
  useEffect(() => setSaved(Number(localStorage.getItem(KEY)) || 0), []);
  const mine = data?.filter((e) => e.my_role !== 'guest');
  return mine?.find((e) => e.id === saved) ?? mine?.find((e) => e.status === 'live') ?? mine?.find((e) => !['closed', 'cancelled'].includes(e.status)) ?? mine?.at(-1);
}

export const remember = (eventId: number) => localStorage.setItem(KEY, String(eventId));

/** The backend sets the sign-in cookie. Whatever the last person was looking at is forgotten. */
export async function signIn(path: string, body?: unknown) {
  await api.post(path, body);
  localStorage.removeItem(KEY);
  await mutate(() => true, undefined, { revalidate: true });
}
export const reload = (path: string) => { location.href = path; };
export const printPage = () => print();
/** Copy a link to one of our pages, or show it if the browser won't allow copying. */
export async function share(path: string, said: string) {
  const url = location.origin + path;
  try { await navigator.clipboard.writeText(url); toast(said); } catch { prompt('Copy this link', url); }
}

/** Keep every open screen of an event up to date: the server says when its history grew. */
export function useLive(eventId: number | undefined, on = true) {
  useEffect(() => {
    if (!eventId || !on) return;
    remember(eventId);
    let latest: number | null = null;
    const source = new EventSource(`/api/events/${eventId}/stream`);
    source.onmessage = (m) => {
      const next = JSON.parse(m.data).latest as number;
      if (latest !== null && next !== latest) refresh();
      latest = next;
    };
    return () => source.close();
  }, [eventId, on]);
}

type Toast = { text: string; undo?: () => void };
let show: (t: Toast) => void = () => {};
export const toast = (text: string, undo?: () => void) => show({ text, undo });
export function useToast() {
  const [t, set] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    show = (next) => {
      clearTimeout(timer.current);
      set(next);
      timer.current = setTimeout(() => set(null), next.undo ? 7000 : 3500);
    };
  }, []);
  return [t, () => set(null)] as const;
}

/**
 * Do something, then refresh. Handles the three things every button needs: no double taps, a plain
 * sentence when it fails, and one key per attempt so a retry can't do the work twice.
 */
export function useAct() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const key = useRef(newKey());
  const act = useCallback(async <T,>(work: (key: string) => Promise<T>, done?: string | ((r: T) => void)): Promise<T | undefined> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await work(key.current);
      key.current = newKey();
      await refresh();
      if (typeof done === 'string') toast(done);
      else done?.(result);
      return result;
    } catch (e) {
      // After a lost connection keep the key: the first try may have worked.
      if (!(e as ApiError).offline) key.current = newKey();
      setError((e as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { act, error, busy, clear: () => setError('') };
}
