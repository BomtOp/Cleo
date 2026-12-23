/**
 * What the phone remembers: who is signed in, which Cleo it talks to, the last answer to every read, and
 * changes waiting for signal. Everything is loaded once at the start so the rest of the app can read it straight away.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN = 'cleo.token';
const READ = 'read:';
const memory = new Map<string, string>();
let token: string | null = null;

const secure = Platform.OS !== 'web'; // the browser preview has no keychain
export async function wake(): Promise<[string, unknown][]> {
  token = secure ? await SecureStore.getItemAsync(TOKEN).catch(() => null) : localStorage.getItem(TOKEN);
  const all = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
  const reads: [string, unknown][] = [];
  for (const [k, v] of all) {
    if (v === null || k === TOKEN) continue;
    if (!k.startsWith(READ)) memory.set(k, v);
    else try { reads.push([k.slice(READ.length), JSON.parse(v)]); } catch { /* half-written when the phone died: read it again */ }
  }
  return reads;
}

export const getToken = () => token;
export function setToken(t: string | null) {
  token = t;
  if (!secure) return t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN);
  (t ? SecureStore.setItemAsync(TOKEN, t) : SecureStore.deleteItemAsync(TOKEN)).catch(() => {});
}

export const store = {
  get: (k: string) => memory.get(k) ?? null,
  set: (k: string, v: string | null) => {
    if (v === null) memory.delete(k);
    else memory.set(k, v);
    (v === null ? AsyncStorage.removeItem(k) : AsyncStorage.setItem(k, v)).catch(() => {});
  },
};
/** Keep the last answer, so a screen opened without signal shows how things stood. */
export const keep = (path: string, data: unknown) => { AsyncStorage.setItem(READ + path, JSON.stringify(data)).catch(() => {}); };
/** Someone signed out: nothing of theirs stays on the phone. */
export async function forgetReads() {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(READ));
  await AsyncStorage.multiRemove(keys).catch(() => {});
}
