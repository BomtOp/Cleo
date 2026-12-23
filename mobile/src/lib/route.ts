import { type Href, router, useLocalSearchParams } from 'expo-router';

/** A piece of the address, such as the code in /passport/2/abc. */
export const useParam = (name: string) => { const v = useLocalSearchParams()[name]; return (Array.isArray(v) ? v[0] : v) ?? ''; };
export const useId = (name = 'id') => Number(useParam(name)) || 0;
export const useQuery = (name: string) => useParam(name) || null;
export const open = (href: string) => router.push(href as Href);
const go = { push: open, replace: (href: string) => router.replace(href as Href) };
export const useGo = () => go;
