'use client';
import { makeApi, makeHooks, refresh, startOver, toast } from '@cleo/shared';
import { useEffect } from 'react';

export { refresh, toast, useToast } from '@cleo/shared';
export const api = makeApi({ base: '/api' });
export const { useApi, useMe, useEvent, useClub, useLiveEvent, useEventHere, useAct } = makeHooks(api);

/** The backend sets the sign-in cookie. Whatever the last person was looking at is forgotten. */
export async function signIn(path: string, body?: unknown) {
  await api.post(path, body);
  await startOver();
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
