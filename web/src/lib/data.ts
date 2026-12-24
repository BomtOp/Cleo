'use client';
import { makeApi, makeHooks, makeKept, refresh, startOver, toast } from '@cleo/shared';
import { useEffect, useState } from 'react';

export { refresh, toast, useLook, useToast } from '@cleo/shared';
export const api = makeApi({ base: '/api' });
export const { useApi, useMe, useEvent, useClub, useLiveEvent, useAct, useNews, useLooks } = makeHooks(api);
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
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.ready.then((r) => r.showNotification(n.title, { body: n.body, icon: '/icon.png', tag: n.title, data: n.link })).catch(() => {});
}
async function subscribeWebPush(reg: ServiceWorkerRegistration) {
  try {
    if (!('pushManager' in reg)) return;
    const pk = await api.get<{ public_key: string }>('/push/public-key');
    const pad = '='.repeat((4 - (pk.public_key.length % 4)) % 4);
    const raw = atob((pk.public_key + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const key = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i);
    let old = await reg.pushManager.getSubscription();
    // Signed up under another key, such as before a new database: that one would never arrive.
    if (old && new Uint8Array(old.options.applicationServerKey ?? new ArrayBuffer(0)).toString() !== key.toString()) { await old.unsubscribe(); old = null; }
    const sub = old || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    const j = sub.toJSON();
    if (j.endpoint && j.keys?.p256dh && j.keys?.auth) {
      await api.post('/push/subscribe', { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    }
  } catch { /* Push is best-effort; in-tab notifications still work. */ }
}

/** Signing out also stops this browser's pushes, so the next person here doesn't get the last one's messages. */
export async function signOut() {
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
    if (sub) { await api.post('/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch { /* still sign out */ }
  await api.post('/auth/logout');
  location.href = '/signin';
}

/** Ask once for permission to show messages while another tab is in front or Cleo is closed. Null where the browser can't. */
export function useBuzz(): { on: boolean; ask: () => void } | null {
  const [state, setState] = useState<NotificationPermission | null>(null);
  useEffect(() => {
    if ('Notification' in window && 'serviceWorker' in navigator) {
      setState(Notification.permission);
      if (Notification.permission === 'granted') {
        navigator.serviceWorker.register('/sw.js').then(subscribeWebPush).catch(() => {});
      }
    }
  }, []);
  if (state === null || state === 'denied') return null;
  return {
    on: state === 'granted',
    ask: () => {
      Notification.requestPermission().then((p) => {
        setState(p);
        if (p === 'granted') return navigator.serviceWorker.register('/sw.js').then((reg) => subscribeWebPush(reg)).then(() => toast("We'll buzz you"));
      }).catch(() => {});
    },
  };
}

export const clipUrl = (key: string) => `/api/clips/${key}`;
/** Play a radio clip. Finishes when the sound does. */
export const playClip = (event: number, clip: number) => new Promise<void>((done, fail) => {
  const sound = new Audio(`/api/events/${event}/radio/audio/${clip}`);
  sound.onended = () => done();
  sound.onerror = fail;
  sound.play().catch(fail);
});

/** Save a file from Cleo: a letter, a report, a bill. The backend gives a link that lasts ten minutes. */
export async function download(kind: string, id: number) {
  const { path } = await api.post<{ path: string }>(`/files/${kind}/${id}`);
  location.href = `/api${path}`; // it arrives as an attachment, so the page stays
}

export const site = () => location.origin;
/** Open another site, such as WhatsApp's own share page. */
export const openOut = (url: string) => { window.open(url, '_blank', 'noopener,noreferrer'); };
/** The device's own share sheet, where there is one. False means there isn't, so the button can hide. */
export function useSheet() {
  const [can, set] = useState(false);
  useEffect(() => set('share' in navigator), []);
  return can;
}
/** Hand a picture to the device's share sheet, which is the only way into an Instagram story. A computer saves it instead. The link goes to the clipboard, for the link sticker. */
export async function sharePicture(path: string, name: string, link: string) {
  navigator.clipboard?.writeText(link).catch(() => {});
  const blob = await (await fetch(`/api${path}`)).blob();
  const file = new File([blob], `${name}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Picture saved and link copied');
}
export async function shareText(text: string, url: string) { await navigator.share({ text, url }).catch(() => {}); }
export async function copy(text: string, said: string) { try { await navigator.clipboard.writeText(text); toast(said); } catch { prompt('Copy this', text); } }
