/** The sites people share to. Cleo opens each one's own share page with the words filled in, and never posts for anyone. */
export type Handles = Partial<Record<'instagram' | 'x' | 'linkedin' | 'youtube', string>>;
export const HANDLE_SITES: [keyof Handles, string, (h: string) => string][] = [
  ['instagram', 'Instagram', (h) => `https://www.instagram.com/${h}/`], ['x', 'X', (h) => `https://x.com/${h}`],
  ['linkedin', 'LinkedIn', (h) => `https://www.linkedin.com/in/${h}`], ['youtube', 'YouTube', (h) => `https://www.youtube.com/@${h}`],
];
export type SiteKey = 'whatsapp' | 'instagram' | 'x' | 'linkedin' | 'telegram';
type Post = { text: string; url: string; club?: Handles };
const q = encodeURIComponent;
const SITES: { key: SiteKey; name: string; go: ((p: Post) => string) | null }[] = [
  { key: 'whatsapp', name: 'WhatsApp', go: (p) => `https://wa.me/?text=${q(`${p.text} ${p.url}`)}` },
  // Instagram has no share page for links, so it gets the event's picture through the phone's share sheet.
  { key: 'instagram', name: 'Instagram', go: null },
  { key: 'x', name: 'X', go: (p) => `https://x.com/intent/post?text=${q(p.club?.x ? `${p.text} @${p.club.x}` : p.text)}&url=${q(p.url)}` },
  { key: 'linkedin', name: 'LinkedIn', go: (p) => `https://www.linkedin.com/sharing/share-offsite/?url=${q(p.url)}` },
  { key: 'telegram', name: 'Telegram', go: (p) => `https://t.me/share/url?url=${q(p.url)}&text=${q(p.text)}` },
];
/** Sites the person has added a handle for come first. */
export const sitesFor = (mine: Handles = {}) => [...SITES].sort((a, b) => Number(!!mine[b.key as keyof Handles]) - Number(!!mine[a.key as keyof Handles]));
