import type { Metadata } from 'next';
import { headers } from 'next/headers';

const API = process.env.API_URL ?? 'http://localhost:8000';
/** Read something public while the page is being made, so that a pasted link shows a picture and a title. A slow or sleeping backend only costs the preview. */
export async function peek<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(API + path, { signal: AbortSignal.timeout(4000), next: { revalidate: 60 } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}
/** WhatsApp and the others need full addresses. */
async function origin() {
  const h = await headers();
  return process.env.RENDER_EXTERNAL_URL ?? `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
}
export async function preview(title: string, description: string, path: string, slug?: string): Promise<Metadata> {
  const site = await origin();
  const images = slug ? [{ url: `${site}/api/public/events/${slug}/card.jpg`, width: 1200, height: 630, alt: title }] : [];
  return { title, description, openGraph: { title, description, url: site + path, siteName: 'Cleo', type: 'website', images }, twitter: { card: slug ? 'summary_large_image' : 'summary', title, description, images } };
}
/** The server runs on UTC, so the campus's own time zone has to be named. */
export const day = (iso: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: process.env.CAMPUS_TZ ?? 'Asia/Kolkata' }).format(new Date(iso));
