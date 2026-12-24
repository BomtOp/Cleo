import { type Api, ApiError, makeApi, makeHooks, makeKept, newKey, type Plan, type Queued, refresh, type Shift, startOver, toast } from '@cleo/shared';
import { File, Paths } from 'expo-file-system';
import { type Href, router, useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback } from 'react';
import { AppState, Linking, Platform, Share, Vibration } from 'react-native';
import { mutate } from 'swr';
import { forgetReads, getToken, keep, setToken, store } from './store';

export { refresh, toast, useLook, useToast } from '@cleo/shared';

/** The phone app talks to the same address as the website, which passes /api on to the backend. */
const SITE = 'cleo.site';
const usual = process.env.EXPO_PUBLIC_SITE_URL || (Platform.OS === 'web' ? '' : 'http://localhost:3000');
export const site = () => store.get(SITE) ?? usual;
export const setSite = (url: string) => { store.set(SITE, url.trim().replace(/\/+$/, '') || null); return startOver(); };

const make = () => makeApi({ base: `${site()}/api`, token: getToken, onSignedOut: () => setToken(null) });
const plain: Api = {
  get: (p) => make().get(p), post: (p, b, k) => make().post(p, b, k), put: (p, b) => make().put(p, b), patch: (p, b) => make().patch(p, b), del: (p) => make().del(p),
};

/* ---- changes made without signal ---- */
type Change = { op_id: string; task_id: number; to: string; base_version: number; reason: string; made_at: string };
type Answer = { op_id: string; result: 'applied' | 'already_synced' | 'conflict' | 'refused'; message?: string };
const QUEUE = 'cleo.queue';
export const waiting = (): Change[] => JSON.parse(store.get(QUEUE) ?? '[]');
const STATUS = /^\/events\/(\d+)\/tasks\/(\d+)\/status$/;

/** Starting, finishing or being stuck on a job works offline. The change is kept with the version the person was looking at. */
function queue(path: string, body: { to: string; reason?: string }): Queued | null {
  const [, event, id] = path.match(STATUS) ?? [];
  if (!id || !['in_progress', 'blocked', 'completed'].includes(body.to)) return null;
  const task_id = Number(id);
  let version: number | undefined;
  // Show the change straight away, and note which version it was made from.
  mutate<Shift[]>('/me/shifts', (old) => old?.map((s) => { if (s.task.id !== task_id) return s; version ??= s.task.version; return { ...s, task: { ...s.task, status: body.to } }; }), { revalidate: false }).then((d) => d && keep('/me/shifts', d));
  mutate<Plan>(`/events/${event}/plan`, (old) => old && { ...old, tasks: old.tasks.map((t) => { if (t.id !== task_id) return t; version ??= t.version; return { ...t, status: body.to }; }) }, { revalidate: false }).then((d) => d && keep(`/events/${event}/plan`, d));
  if (version === undefined) return null;
  const queue = waiting();
  const earlier = queue.find((c) => c.task_id === task_id); // start then finish, both offline: only the last one matters
  store.set(QUEUE, JSON.stringify([...queue.filter((c) => c !== earlier), { op_id: newKey(), task_id, to: body.to, base_version: earlier?.base_version ?? version, reason: body.reason ?? '', made_at: new Date().toISOString() }]));
  return { queued: true };
}

let sending = false;
/** Send what was kept. The server applies each change once, and asks an organiser if someone else changed the job meanwhile. */
export async function sendWaiting() {
  const changes = waiting();
  if (sending || !changes.length || !getToken()) return;
  sending = true;
  try {
    const results = await plain.post<Answer[]>('/sync', { changes });
    const answered = new Set(results.map((r) => r.op_id));
    store.set(QUEUE, JSON.stringify(waiting().filter((c) => !answered.has(c.op_id))));
    toast(results.find((r) => r.message)?.message ?? 'Back online. Your changes went through');
    await refresh();
  } catch { /* still no signal: try again later */ } finally {
    sending = false;
  }
}

export const api: Api = {
  ...plain,
  get: async <T,>(path: string) => {
    const data = await plain.get<T>(path);
    if (waiting().length) sendWaiting(); // something got through, so there's signal again
    return data;
  },
  post: async <T,>(path: string, body?: unknown, key?: string) => {
    try {
      return await plain.post<T>(path, body, key);
    } catch (e) {
      const kept = e instanceof ApiError && e.offline && queue(path, body as { to: string });
      if (kept) return kept as T;
      throw e;
    }
  },
};
export const { useApi, useMe, useEvent, useClub, useLiveEvent, useAct, useNews, useLooks } = makeHooks(api, keep);
export const useKept = makeKept(store);
export const photoUrl = (key: string, small = false) => `${site()}/api/photos/${key}.jpg${small ? '?small=true' : ''}`;

/** Signing in gives a token, kept in the phone's keychain. The last person's data goes first. */
export async function signIn(path: string, body?: unknown) {
  const { token } = await plain.post<{ token: string }>(path, body);
  await clear();
  setToken(token);
  await startOver();
}
async function clear() {
  store.set(QUEUE, null);
  await forgetReads();
}
export async function signOut() {
  await plain.post('/auth/logout').catch(() => {}); // signing out has to work without signal too
  setToken(null);
  await clear();
  await startOver();
}

/** While an event's screen is in front, ask every few seconds whether anything changed. */
export function useLive(eventId: number | undefined, on = true) {
  useFocusEffect(useCallback(() => {
    if (!eventId || !on) return;
    let latest: number | null = null;
    const ask = async () => {
      if (AppState.currentState !== 'active' && Platform.OS !== 'web') return;
      try {
        const next = (await api.get<{ latest: number }>(`/events/${eventId}/pulse`)).latest;
        if (latest !== null && next !== latest) refresh();
        latest = next;
      } catch { /* the screen already says when it's offline */ }
    };
    ask();
    const timer = setInterval(ask, 4000);
    return () => clearInterval(timer);
  }, [eventId, on]));
}

export async function share(path: string, said: string) {
  const url = site() + path;
  if (Platform.OS !== 'web') return void Share.share({ message: url });
  await navigator.clipboard?.writeText(url).catch(() => {});
  toast(said);
}
/** Phones print badly, so this opens the website's version. */
export const printPage = () => { Linking.openURL(`${site()}/me/passport`).catch(() => toast("Can't open the website")); };
export const reload = (path: string) => { setToken(null); clear().then(startOver); router.replace(path as Href); };
/** A message came in while the app is open. */
export function ring(n: { title: string; link: string }) {
  if (Platform.OS !== 'web') Vibration.vibrate(n.title.startsWith('Emergency') ? [0, 400, 150, 400] : 60);
  toast(n.title, n.link ? () => router.push(n.link as Href) : undefined, 'Open');
}
/** Messages show inside the app while it's open. There's no push when it's closed, so there's nothing to ask for. */
export const useBuzz = (): { on: boolean; ask: () => void } | null => null;

export const clipUrl = (key: string) => `${site()}/api/clips/${key}`;

/** Files open in the phone's own browser, which saves or shows them. The link lasts ten minutes. */
export async function download(kind: string, id: number) {
  const { path } = await api.post<{ path: string }>(`/files/${kind}/${id}`);
  openOut(`${site()}/api${path}`);
}
/** There's no sound player in the app, so a radio clip opens in the phone's browser. */
export const playClip = (_event: number, clip: number) => download('radio', clip);
export const openOut = (url: string) => { Linking.openURL(url).catch(() => toast("Can't open that here")); };
export const useSheet = () => Platform.OS !== 'web';
/** Hand a picture to the phone's share sheet, which is the only way into an Instagram story. */
export async function sharePicture(path: string, name: string, link: string) {
  const url = `${site()}/api${path}`;
  if (Platform.OS === 'web') return openOut(url);
  try {
    const file = await File.downloadFileAsync(url, new File(Paths.cache, `${name}.jpg`), { idempotent: true });
    await Sharing.shareAsync(file.uri, { mimeType: 'image/jpeg', dialogTitle: link });
  } catch {
    toast("Couldn't get the picture. Try again");
  }
}
export async function shareText(text: string, url: string) { await Share.share({ message: `${text} ${url}` }).catch(() => {}); }
/** Phones copy from the share sheet, which is where people look for it. */
export async function copy(text: string, said: string) {
  if (Platform.OS !== 'web') return void Share.share({ message: text });
  await navigator.clipboard?.writeText(text).catch(() => {});
  toast(said);
}
