/** The reading, saving and toast hooks. Both apps use these; each one brings its own way to reach the server and to remember things. */
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR, { mutate, type SWRResponse } from 'swr';
import { type Api, type ApiError, newKey } from './api';
import type { Club, EventDetail, EventOut, Me } from './types';

/** Somewhere small to keep things between visits. */
export type Store = { get: (key: string) => string | null; set: (key: string, value: string | null) => void };
/** The phone app gives this back when a change is kept on the phone until there's signal. */
export type Queued = { queued: true };
const QUEUED = "Saved on this phone. It'll go through when you're back online";

export const refresh = () => mutate(() => true);
/** Forget everything that was read, then read whatever is on screen again. */
export const startOver = () => mutate(() => true, undefined, { revalidate: true });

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

const KEY = 'cleo.event';
export function makeHooks(api: Api, store: Store, keep?: (path: string, data: unknown) => void) {
  /** Read something. Every screen's reads go through here, so they all refresh together. */
  function useApi<T>(path: string | null | false): SWRResponse<T, ApiError> {
    return useSWR<T, ApiError>(path || null, api.get, {
      keepPreviousData: false,
      shouldRetryOnError: (e: ApiError) => e.offline || e.status >= 500,
      errorRetryInterval: 4000,
      onSuccess: (data) => { if (path) keep?.(path, data); },
    });
  }
  const useMe = () => useApi<Me>('/me');
  const useEvent = (id: number) => useApi<EventDetail>(`/events/${id}`);
  const useClub = (id: number) => useApi<Club>(`/clubs/${id}`);

  /** The event the dock points at: the last one opened, or whichever is on now. */
  function useCurrentEvent(): EventOut | undefined {
    const { data } = useApi<EventOut[]>('/events');
    const [saved, setSaved] = useState(0);
    useEffect(() => setSaved(Number(store.get(KEY)) || 0), []);
    const mine = data?.filter((e) => e.my_role !== 'guest');
    return mine?.find((e) => e.id === saved) ?? mine?.find((e) => e.status === 'live') ?? mine?.find((e) => !['closed', 'cancelled'].includes(e.status)) ?? mine?.at(-1);
  }
  const remember = (eventId: number | null) => store.set(KEY, eventId === null ? null : String(eventId));

  /**
   * Do something, then refresh. Handles the three things every button needs: no double taps, a plain
   * sentence when it fails, and one key per attempt so a retry can't do the work twice.
   */
  function useAct() {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    const saved = useRef(false);
    const latest = useRef(0);
    const key = useRef(newKey());
    // Once the change is saved and the screen has redrawn with it, the next button may be pressed,
    // even while slower parts of the page are still loading.
    useEffect(() => {
      if (saved.current) saved.current = running.current = false;
    });
    const act = useCallback(async <T,>(work: (key: string) => Promise<T>, done?: string | ((r: T) => void)): Promise<T | undefined> => {
      if (running.current) return;
      running.current = true;
      const mine = ++latest.current;
      setBusy(true);
      setError('');
      try {
        const result = await work(key.current);
        key.current = newKey();
        saved.current = true;
        await refresh();
        if ((result as Partial<Queued> | undefined)?.queued) toast(QUEUED);
        else if (typeof done === 'string') toast(done);
        else done?.(result);
        return result;
      } catch (e) {
        // After a lost connection keep the key: the first try may have worked.
        if (!(e as ApiError).offline) key.current = newKey();
        setError((e as Error).message);
      } finally {
        if (mine === latest.current) {
          saved.current = running.current = false;
          setBusy(false);
        }
      }
    }, []);
    return { act, error, busy, clear: () => setError('') };
  }

  return { useApi, useMe, useEvent, useClub, useCurrentEvent, remember, useAct };
}
