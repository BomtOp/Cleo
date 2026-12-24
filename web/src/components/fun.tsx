'use client';
import { type Alert, away, CLEO, date, first, type Look, lookFor, type Mood, person, type Pic, type PosterOf, posterArt, type Stamp, timeFull } from '@cleo/shared';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { clipUrl, photoUrl, toast } from '@/lib/data';
import { isCalm } from '@/lib/spring';
import { Face, Mark } from './ui';

/* ---- posters ---- */
const Art = ({ html }: { html: string }) => <span className="art" aria-hidden dangerouslySetInnerHTML={{ __html: html }} />;
/** A poster for an event: the one its club uploaded, or one Cleo draws. The sticker says when, or that it's on. */
export function Poster({ e, href, big }: { e: PosterOf; href?: string; big?: boolean }) {
  const inner = <>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {e.poster ? <img className="art" src={photoUrl(e.poster, !big)} alt={`Poster for ${e.name}`} /> : <Art html={posterArt(e.name, e.colour)} />}
    <span className={`sticker ${e.status === 'live' ? 'on' : ''}`}>{e.status === 'live' ? 'On now!' : e.status === 'closed' ? 'Been and gone' : date(e.starts_at)}</span>
    {!e.poster && <span className="plate">{e.name}{!big && e.status !== 'closed' && <small>{e.status === 'live' ? `Until it's over` : `${timeFull(e.starts_at)}, ${away(e.starts_at)}`}</small>}</span>}
  </>;
  const c = `poster ${big ? 'big-one' : ''} ${e.poster ? 'own' : ''}`;
  return href ? <Link className={c} href={href}>{inner}</Link> : <div className={c}>{inner}</div>;
}
/** Posters side by side, to flick through. */
export const Rail = ({ label, children }: { label: string; children: ReactNode }) => <section className="rail span2" aria-label={label} tabIndex={0}>{children}</section>;
export const Wall = ({ children }: { children: ReactNode }) => <div className="wall">{children}</div>;
/** Uses the whole width on a computer. */
export const Wide = ({ children }: { children: ReactNode }) => <div className="span2 stack">{children}</div>;

/* ---- alerts ---- */
export const Alarm = ({ a, end }: { a: Alert; end?: ReactNode }) => (
  <div className={`alarm ${a.kind}`} role={a.kind === 'emergency' ? 'alert' : 'status'}><Mark is={a.kind === 'emergency' ? 'bad' : 'time'} /><span><b>{a.title}</b>{a.body && <>{a.body} </>}<small>{away(a.created_at)}</small></span>{end}</div>
);
export const Alarms = ({ list }: { list?: Alert[] }) => (list?.length ? <div className="span2 alarms">{list.map((a) => <Alarm key={a.id} a={a} />)}</div> : null);
export const Call = ({ phone, label }: { phone: string; label: string }) => <a className="btn sm call" href={`tel:${phone.replace(/ /g, '')}`} aria-label={`Call ${label}`}>{phone}</a>;

/* ---- a box you tick ---- */
export function Tick({ on, label, flip }: { on: boolean; label: string; flip?: () => void }) {
  const face = <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12.500l5 5L19.500 7" /></svg>;
  return flip ? <button type="button" className="tick" role="checkbox" aria-checked={on} aria-label={label} onClick={flip}>{face}</button> : <span className="tick" role="img" aria-label={on ? 'Done' : 'Not yet'} data-on={on}>{face}</span>;
}

/* ---- photos ---- */
/** Make a picture small enough to send on a weak signal, and turn it into text the server can read. */
async function pack(file: File): Promise<string> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const by = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * by);
  canvas.height = Math.round(img.height * by);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}
export function PickPhoto({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (data: string) => void }) {
  return <label className={`btn pickphoto ${go ? 'go' : ''}`} aria-busy={busy}>{children}
    <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) pack(file).then(pick, () => toast("That file isn't a picture we can open"));
    }} /></label>;
}
/** A PDF or a picture of a paper, up to 5 MB. */
export function PickFile({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (data: string, name: string) => void }) {
  return <label className={`btn pickphoto ${go ? 'go' : ''}`} aria-busy={busy}>{children}
    <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} onChange={(e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) return toast('That file is too big. Try one under 5 MB');
      const read = new FileReader();
      read.onload = () => pick(String(read.result), file.name);
      read.onerror = () => toast("Couldn't read that file");
      read.readAsDataURL(file);
    }} /></label>;
}
// eslint-disable-next-line @next/next/no-img-element
export const Preview = ({ data, alt }: { data: string; alt: string }) => <img className="preview" src={data} alt={alt} />;
/** A short video, with a still from it for the cover. */
export function PickClip({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (clip: string, still: string) => void }) {
  const [working, setWorking] = useState(false);
  const read = async (file: File) => {
    if (file.size > 8 * 1024 * 1024) return toast('That video is too big. Try one under 8 MB, about half a minute');
    setWorking(true);
    const clip = await new Promise<string>((yes, no) => { const r = new FileReader(); r.onload = () => yes(String(r.result)); r.onerror = no; r.readAsDataURL(file); }).catch(() => '');
    setWorking(false);
    if (!clip) return toast("Couldn't read that file");
    pick(clip, await still(file));
  };
  return <label className={`btn pickphoto ${go ? 'go' : ''}`} aria-busy={busy || working}>{children}
    <input type="file" accept="video/mp4,video/webm,video/quicktime" disabled={busy || working} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) read(file); }} /></label>;
}
/** One frame of a video as a picture. Empty when the browser can't play it; the backend then draws a cover. */
function still(file: File): Promise<string> {
  return new Promise((done) => {
    const v = document.createElement('video');
    const end = (picture: string) => { clearTimeout(timer); URL.revokeObjectURL(v.src); done(picture); };
    const timer = setTimeout(() => end(''), 5000);
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 2); };
    v.onseeked = () => {
      const canvas = document.createElement('canvas');
      const by = Math.min(1, 1280 / Math.max(v.videoWidth, 1));
      canvas.width = Math.round(v.videoWidth * by);
      canvas.height = Math.round(v.videoHeight * by);
      if (!canvas.width) return end('');
      canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
      end(canvas.toDataURL('image/jpeg', 0.8));
    };
    v.onerror = () => end('');
    v.src = URL.createObjectURL(file);
  });
}
/** `on` marks the ones that are ticked. */
export function Snaps({ list, open, on }: { list: Pic[]; open: (id: number) => void; on?: number[] }) {
  return <ul className="snaps">{list.map((p, i) => <li key={p.id} style={{ '--tilt': `${[-2, 1.5, -1, 2.2, 0.8, -1.8][i % 6]}deg` } as React.CSSProperties}><button type="button" className={on?.includes(p.id) ? 'picked' : ''} aria-pressed={on ? on.includes(p.id) : undefined} onClick={() => open(p.id)} aria-label={`${p.clip ? 'Video' : 'Photo'} by ${p.by}${p.caption ? `: ${p.caption}` : ''}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={photoUrl(p.key, true)} alt="" loading="lazy" style={{ aspectRatio: '1' }} className={p.hidden || p.state === 'rejected' ? 'gone' : ''} />
    {p.clip && <em aria-hidden>▶</em>}<span>{p.caption || first(p.by)}</span>{p.state === 'waiting' ? <i>Waiting</i> : !!p.loves && <i className={p.loved ? 'loved' : ''}>♥ {p.loves}</i>}</button></li>)}</ul>;
}
export const BigSnap = ({ p }: { p: Pic }) => (p.clip ? <video className="preview" controls playsInline preload="metadata" poster={photoUrl(p.key)} src={clipUrl(p.key)} aria-label={p.caption || `Video by ${p.by}`} />
  // eslint-disable-next-line @next/next/no-img-element
  : <img className="preview" src={photoUrl(p.key)} alt={p.caption || `Photo by ${p.by}`} width={p.width} height={p.height} />);
/** A company's logo, or its name until there is one. */
export const Logo = ({ photo, name }: { photo: string; name: string }) => <span className="logo">
  {/* eslint-disable-next-line @next/next/no-img-element */}
  {photo ? <img src={photoUrl(photo, true)} alt={name} /> : <b>{name}</b>}</span>;
export const Logos = ({ children }: { children: ReactNode }) => <div className="logos">{children}</div>;
/** A code that opens one of Cleo's own pages, to print or show. */
// eslint-disable-next-line @next/next/no-img-element
export const PageCode = ({ path, label }: { path: string; label: string }) => <><img className="qr" src={`/api/qr.svg?path=${encodeURIComponent(path)}`} alt={`QR code for ${label}`} width={220} height={220} /><p className="note">{label}</p></>;

/* ---- chat ---- */
/** The conversation, kept scrolled to the newest message unless someone is reading back. */
export function Talk({ last, short, children }: { last: number; short?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const low = useRef(true);
  useEffect(() => { if (low.current) box.current?.scrollTo({ top: box.current.scrollHeight }); }, [last]);
  return <div ref={box} className={`talk ${short ? 'short' : ''}`} role="log" aria-label="Messages" tabIndex={0} onScroll={(e) => { const b = e.currentTarget; low.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>{children}</div>;
}
export const Bubble = ({ id, name, mine, at, loud, children }: { id: number; name: string; mine?: boolean; at: string; loud?: boolean; children: ReactNode }) => (
  <div className={`bub ${mine ? 'me' : ''} ${loud ? 'loud' : ''}`}>{!mine && (id ? <Face id={id} /> : <CleoFace />)}<div><small>{mine ? 'You' : name}, {timeFull(at)}</small><div className="said">{children}</div></div></div>
);

/** Cleo herself, for the things she says. */
export const CleoFace = () => <span className="face" aria-hidden dangerouslySetInnerHTML={{ __html: person({ ...CLEO, board: 0 }) }} />;

/* ---- stars, guests and ideas ---- */
const STAR = 'M12 1.800l3.100 6.600 7.200.900-5.300 5 1.400 7.200L12 18l-6.400 3.500L7 14.300l-5.300-5 7.200-.900z';
const OneStar = ({ on }: { on: boolean }) => <svg viewBox="0 0 24 24" className={on ? 'on' : ''} aria-hidden><path d={STAR} /></svg>;
/** A row of five. With `pick` it's a question, without it's an answer. */
export function Stars({ n, pick, big }: { n: number; pick?: (n: number) => void; big?: boolean }) {
  if (!pick) return <span className={`stars ${big ? 'big-stars' : ''}`} role="img" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <OneStar key={i} on={i <= Math.round(n)} />)}</span>;
  return <div className="stars ask" role="radiogroup" aria-label="Stars">{[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" role="radio" aria-checked={n === i} aria-label={i === 1 ? '1 star' : `${i} stars`} onClick={() => pick(i)}><OneStar on={i <= n} /></button>)}</div>;
}
/** A guest's photo, or a drawn person until there is one. */
export const Portrait = ({ photo, name, id, big }: { photo: string; name: string; id: number; big?: boolean }) => <span className={`portrait ${big ? 'big-one' : ''}`}>
  {/* eslint-disable-next-line @next/next/no-img-element */}
  {photo ? <img src={photoUrl(photo, !big)} alt={name} /> : <span aria-hidden dangerouslySetInnerHTML={{ __html: person(lookFor(id + 5000)) }} />}</span>;
/** The share buttons, side by side. */
export const Sites = ({ children }: { children: ReactNode }) => <div className="sites">{children}</div>;
/** Leaves Cleo, so it opens in its own tab. */
export const OutLink = ({ href, children }: { href: string; children: ReactNode }) => <a className="link" href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
/** Someone's suggestion as a sticky note. */
export const IdeaCard = ({ text }: { text: string }) => <div className="idea"><p style={{ fontSize: text.length > 90 ? 26 : text.length > 45 ? 32 : 40 }}>{text}</p></div>;
/** The next card, peeking out from under this one. */
export const Pile = ({ more, children }: { more: boolean; children: ReactNode }) => <div className={more ? 'behind' : ''}>{children}</div>;
/** How many swiped right, as a bar with the number in it. */
export const Votes = ({ up, down }: { up: number; down: number }) => { const all = up + down; return <div className="votes" role="img" aria-label={`${up} for, ${down} against`}><i style={{ width: `${all ? (up / all) * 100 : 0}%` }} /><b>{up} yes</b><b>{down} no</b></div>; };

/* ---- playful ---- */
export const Stamps = ({ list }: { list: Stamp[] }) => <ul className="stamps">{list.map((s, i) => <li key={s.key} className={s.got ? 'got' : ''} style={{ '--tilt': `${[-6, 4, -3, 7, -5, 3][i % 6]}deg` } as React.CSSProperties}><i aria-hidden>{s.got ? '★' : i + 1}</i><b>{s.title}</b><small>{s.got ? 'Got it' : s.how}</small></li>)}</ul>;
export const Swatches = ({ label, list, on, pick }: { label: string; list: string[]; on: string; pick: (c: string) => void }) => <div className="swatches" role="group" aria-label={label}>{list.map((c, i) => <button key={c} type="button" aria-pressed={on === c} aria-label={`${label} ${i + 1}`} style={{ background: c }} onClick={() => pick(c)} />)}</div>;
/** The avatar being edited, on its own little stage. It hops each time something changes. */
export function Mirror({ look, mood = 'happy' }: { look: Look; mood?: Mood }) {
  return <div className="mirror"><span key={isCalm() ? 0 : JSON.stringify(look)} className="fig hop wave" aria-hidden dangerouslySetInnerHTML={{ __html: person(look, mood) }} /></div>;
}
const SHOUTS = ['WOW', 'YES', 'BOOM', 'WOO', 'HEY', 'MORE'];
/** Tap as fast as you like. Taps are gathered up and sent together, so a loud room doesn't mean a thousand requests. */
export function CheerBtn({ total, left, send }: { total: number; left: number; send: (n: number) => Promise<unknown> }) {
  const [shouts, setShouts] = useState<{ id: number; x: number; text: string }[]>([]);
  const [taps, setTaps] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const waiting = useRef(0);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => () => clearTimeout(timer.current), []);
  const flush = () => { const n = waiting.current; waiting.current = 0; latest.current(n).finally(() => setTaps((t) => Math.max(0, t - n))); };
  const tap = () => {
    if (left - taps <= 0) return;
    waiting.current++;
    setTaps(taps + 1);
    const id = Date.now() + Math.random();
    if (!isCalm()) { setShouts((s) => [...s.slice(-8), { id, x: 10 + Math.random() * 75, text: SHOUTS[Math.floor(Math.random() * SHOUTS.length)] }]); setTimeout(() => setShouts((s) => s.filter((x) => x.id !== id)), 900); }
    clearTimeout(timer.current);
    if (waiting.current >= 10) flush(); else timer.current = setTimeout(flush, 700);
  };
  return <div className="cheerbox">{shouts.map((s) => <span key={s.id} className="shout" style={{ left: `${s.x}%` }} aria-hidden>{s.text}!</span>)}
    <button type="button" className="btn cheerbtn" onClick={tap} disabled={left - taps <= 0}>{left - taps > 0 ? 'Cheer!' : "You've lost your voice"}</button><p aria-live="off"><b>{total + taps}</b> cheers so far</p></div>;
}
export const Peek = ({ mood = 'happy' as Mood }) => <span className="peekin" aria-hidden dangerouslySetInnerHTML={{ __html: person({ ...CLEO, board: 0 }, mood) }} />;
