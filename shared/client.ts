/** The reading, saving and toast hooks. Both apps use these; each one brings its own way to reach the server and to remember things. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import useSWR, { mutate, type SWRResponse } from 'swr';
import { type Api, type ApiError, newKey } from './api';
import { chosenLook, type Look, lookFor, setLooks, watchLooks } from './figures';
import type { Club, EventDetail, EventOut, Me, Notifications } from './types';

/** Somewhere small to keep things between visits. */
export type Store = { get: (key: string) => string | null; set: (key: string, value: string | null) => void };
/** The phone app gives this back when a change is kept on the phone until there's signal. */
export type Queued = { queued: true };
const QUEUED = "Saved on this phone. It'll go through when you're back online";

export const refresh = () => mutate(() => true);
/** Forget everything that was read, then read whatever is on screen again. */
export const startOver = () => mutate(() => true, undefined, { revalidate: true });

type Toast = { text: string; undo?: () => void; label?: string };
let show: (t: Toast) => void = () => {};
export const toast = (text: string, undo?: () => void, label = 'Undo') => show({ text, undo, label });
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

/** How someone looks. Redraws if they change it. */
export function useLook(id: number): Look {
  useSyncExternalStore(watchLooks, () => chosenLook(id), () => undefined);
  return lookFor(id);
}

/** Remember a small choice on this device only, such as what's already in someone's bag. */
export const makeKept = (store: Store) => function useKept<T>(key: string, start: T): [T, (v: T) => void] {
  const [v, set] = useState(start);
  useEffect(() => {
    try { const old = store.get(key); if (old) set(JSON.parse(old)); } catch { /* unreadable: start again */ }
  }, [key]);
  return [v, (next) => { set(next); store.set(key, JSON.stringify(next)); }];
};

export function makeHooks(api: Api, keep?: (path: string, data: unknown) => void) {
  /** Read something. Every screen's reads go through here, so they all refresh together. `every` asks again on a timer, in milliseconds. */
  function useApi<T>(path: string | null | false, every = 0): SWRResponse<T, ApiError> {
    return useSWR<T, ApiError>(path || null, api.get, {
      keepPreviousData: false,
      shouldRetryOnError: (e: ApiError) => e.offline || e.status >= 500,
      errorRetryInterval: 4000,
      refreshInterval: every,
      onSuccess: (data) => { if (path) keep?.(path, data); },
    });
  }
  const useMe = () => useApi<Me>('/me');
  const useEvent = (id: number) => useApi<EventDetail>(`/events/${id}`);
  const useClub = (id: number) => useApi<Club>(`/clubs/${id}`);

  /** Messages for this person. When one arrives while they're here, `ring` is called with it. */
  function useNews(signedIn: boolean, ring: (n: Notifications['items'][number]) => void): Notifications | undefined {
    const { data } = useApi<Notifications>(signedIn && '/notifications', 15000);
    const last = useRef<number | null>(null);
    const latest = useRef(ring);
    latest.current = ring;
    useEffect(() => {
      if (!data) return;
      const top = data.items[0]?.id ?? 0;
      if (last.current !== null && top > last.current && !data.items[0].read_at) latest.current(data.items[0]);
      last.current = Math.max(last.current ?? 0, top);
    }, [data]);
    return data;
  }
  /** Fetch the avatars people have edited, once for every screen. */
  function useLooks(signedIn: boolean) {
    const { data } = useApi<Record<string, Look>>(signedIn && '/looks');
    useEffect(() => { if (data) setLooks(data); }, [data]);
  }

  /** The event running now that this person works on, if there is one. */
  function useLiveEvent(): EventOut | undefined {
    return useApi<EventOut[]>('/events').data?.find((e) => e.status === 'live' && e.my_role !== 'guest');
  }
  /** The event whose tools the menu should show: only while someone who works on it is inside it. */
  function useEventHere(path: string): number | undefined {
    const { data } = useApi<EventOut[]>('/events');
    const id = Number(path.match(/^\/events\/(\d+)/)?.[1]);
    return id && (!data || data.some((e) => e.id === id && e.my_role !== 'guest')) ? id : undefined;
  }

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

  return { useApi, useMe, useEvent, useClub, useLiveEvent, useEventHere, useAct, useNews, useLooks };
}
