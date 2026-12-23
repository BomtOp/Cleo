'use client';
import { makeApi, makeHooks, makeKept, refresh, startOver, toast } from '@cleo/shared';
import { useEffect, useState } from 'react';

export { refresh, toast, useLook, useToast } from '@cleo/shared';
export const api = makeApi({ base: '/api' });
export const { useApi, useMe, useEvent, useClub, useLiveEvent, useEventHere, useAct, useNews, useLooks } = makeHooks(api);
/** Private browsing can refuse storage, and nothing kept here matters enough to fail over. */
export const useKept = makeKept({
  get: (k) => localStorage.getItem(k),
  set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* full or refused */ } },
});
export const photoUrl = (key: string, small = false) => `/api/photos/${key}.jpg${small ? '?small=true' : ''}`;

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

/** A message came in while the site is open: say so here, and through the computer or phone itself if they're looking elsewhere. */
export function ring(n: { title: string; body: string; link: string }) {
  toast(n.title, n.link ? () => reload(n.link) : undefined, 'Open');
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.ready.then((r) => r.showNotification(n.title, { body: n.body, icon: '/icon.png', data: n.link })).catch(() => {});
}
/** Ask once for permission to show messages while another tab is in front. Null where the browser can't. */
export function useBuzz(): { on: boolean; ask: () => void } | null {
  const [state, setState] = useState<NotificationPermission | null>(null);
  useEffect(() => { if ('Notification' in window && 'serviceWorker' in navigator) { setState(Notification.permission); if (Notification.permission === 'granted') navigator.serviceWorker.register('/sw.js').catch(() => {}); } }, []);
  if (state === null || state === 'denied') return null;
  return { on: state === 'granted', ask: () => { Notification.requestPermission().then((p) => { setState(p); if (p === 'granted') return navigator.serviceWorker.register('/sw.js').then(() => toast("We'll buzz you")); }).catch(() => {}); } };
}
