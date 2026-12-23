'use client';
import { type ApiError, CLEO, type Look, lookFor, type Mood, type Notifications } from '@cleo/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { api, useApi, useEventHere, useMe, useToast } from '@/lib/data';
import { isCalm, setCalm } from '@/lib/spring';
import { Btn, Figure, Mark, Panel, Switch, Walker } from './ui';

const ICONS = {
  quad: <><path d="M3 12L14 4l11 8M6 11v13h16V11" /><path d="M11 24v-7h6v7" /></>,
  crew: <><circle cx="10" cy="9" r="5" /><path d="M2 24c0-6 3-9 8-9s8 3 8 9M19 5a5 5 0 010 9M22 16c3 1 4 4 4 8" /></>,
  report: <path d="M5 11v7h4l10 5V6L9 11zM23 11v7" />,
  kit: <path d="M3 10h22v14H3zM10 10V5h8v5M3 16h22" />,
  notes: <path d="M6 3h16v22H6zM11 9h6M11 14h6" />,
  ticket: <path d="M3 8h22v4a3 3 0 000 5v4H3v-4a3 3 0 000-5zM17 8v13" />,
  me: <><circle cx="14" cy="9" r="5" /><path d="M4 25c0-7 4-10 10-10s10 3 10 10" /></>,
};
const Icon = ({ is }: { is: keyof typeof ICONS }) => <svg viewBox="0 0 28 28" aria-hidden>{ICONS[is]}</svg>;

export function Dock() {
  const path = usePathname();
  const e = useEventHere(path);
  const base = `/events/${e}`;
  const items: [string, keyof typeof ICONS, string][] = e
    ? [['Quad', 'quad', base], ['Crew', 'crew', `${base}/crew`], ['Report', 'report', `${base}/report`], ['Kit', 'kit', `${base}/resources`], ['Notes', 'notes', `${base}/notes`]]
    : [['Home', 'quad', '/campus'], ["What's on", 'notes', '/events'], ['Clubs', 'crew', '/clubs'], ['Shifts', 'kit', '/me'], ['Tickets', 'ticket', '/me/tickets']];
  return (
    <nav className="dock" aria-label="Main">
      {items.map(([name, icon, href], i) => {
        const on = path === href || (!e && ['/events', '/clubs'].includes(href) && path.startsWith(`${href}/`));
        return <Link key={name} href={href} className={`${i === 2 ? 'mid' : ''} ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}><Icon is={icon} />{name}</Link>;
      })}
    </nav>
  );
}

function Bar({ event, club }: { event?: { id: number; name: string; my_role?: string }; club?: { id: number; name: string } }) {
  const [open, setOpen] = useState<'' | 'event' | 'me'>('');
  const { data: me } = useMe();
  const { data: news } = useApi<Notifications>(me ? '/notifications' : null);
  const path = usePathname();
  useEffect(() => setOpen(''), [path]);
  const base = event && `/events/${event.id}`;
  const manage = ['lead', 'organiser', 'faculty'].includes(event?.my_role ?? '');
  const links: [string, string][] = base ? [
    ['The quad', base], ['Plan', `${base}/plan`], ['Programme', `${base}/schedule`], ['Map and crowds', `${base}/map`], ['Problems', `${base}/incidents`],
    ...(event.my_role !== 'faculty' ? [['Door check-in', `${base}/door`] as [string, string]] : []),
    ...(manage ? [['Money', `${base}/money`], ['Risks', `${base}/risks`], ['Team and approval', `${base}/team`]] as [string, string][] : []),
  ] : [];
  return (
    <div className="bar">
      {event && <Link className="icon home-link" href="/campus" aria-label="Campus home"><Icon is="quad" /></Link>}
      {event && event.my_role !== 'guest' ? <button onClick={() => setOpen(open === 'event' ? '' : 'event')} aria-expanded={open === 'event'}><span className="name">{event.name}</span>&nbsp;▾</button>
        : club ? <Link href={`/clubs/${club.id}`}><span className="name">{club.name}</span></Link> : <Link href="/campus">Cleo</Link>}
      <span className="right">
        {me && <>
          <Link className="icon" href="/inbox" aria-label={`Messages, ${news?.unread ?? 0} new`}>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#1B1830" strokeWidth="3" strokeLinejoin="round"><path d="M4 21h20l-3-5v-5a7 7 0 00-14 0v5zM11 25h6" /></svg>{!!news?.unread && <b>{news.unread > 9 ? '9+' : news.unread}</b>}
          </Link>
          <button className="icon" onClick={() => setOpen(open === 'me' ? '' : 'me')} aria-label="You and settings" aria-expanded={open === 'me'}>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#1B1830" strokeWidth="3" strokeLinecap="round"><circle cx="14" cy="9" r="5" fill="#fff" /><path d="M4 25c0-7 4-10 10-10s10 3 10 10" /></svg>
          </button>
        </>}
      </span>
      {open && <button aria-label="Close menu" onClick={() => setOpen('')} style={{ position: 'fixed', inset: 0, zIndex: 39, maxWidth: 'none' }} />}
      {open === 'event' && <nav className="panel pop left" aria-label="This event">{links.map(([t, h]) => <Link key={h} href={h} aria-current={path === h ? 'page' : undefined}>{t}</Link>)}</nav>}
      {open === 'me' && me && <nav className="panel pop" aria-label="You">
        <Link href="/me">{me.name}: shifts and profile</Link><Link href="/me/tickets">My tickets</Link><Link href="/events">All events</Link><Link href="/clubs">All clubs</Link>
        {me.campus_role !== 'student' && <Link href="/approvals">Approvals</Link>}
        <LessMovement />
        <Link href="/signin" onClick={async (ev) => { ev.preventDefault(); await api.post('/auth/logout'); location.href = '/signin'; }}>Sign out</Link>
      </nav>}
    </div>
  );
}

function LessMovement() {
  const [on, set] = useState(isCalm());
  return <Switch on={on} set={(v) => { set(v); setCalm(v); localStorage.setItem('cleo.calm', v ? '1' : '0'); }}>Less movement</Switch>;
}

/** Someone standing on the strip of ground. x is a percentage of its width. */
export function Stander({ look, x, name, note, mood, wave, size = 0.9 }: { look: Look; x: number; name?: string; note?: string; mood?: Mood; wave?: boolean; size?: number }) {
  return <>
    <div className={`per ${wave ? 'wave' : ''}`} style={{ left: `${x}%`, transform: `translateY(${136 - 126 * size}px) scale(${size})` }}><Figure look={look} mood={mood} /></div>
    {name && <span className="who" style={{ left: `${x}%`, top: 149 }}>{name}{note && <small>{note}</small>}</span>}
  </>;
}
export const Crowd = ({ people }: { people: { id: number; name: string; note?: string }[] }) => (
  <div className="set">{people.slice(0, 5).map((p, i, all) => <Stander key={p.id} look={lookFor(p.id)} x={(100 / all.length) * (i + 0.5)} name={p.name.split(' ')[0]} note={p.note} wave={!i} size={all.length > 3 ? 0.75 : 0.9} />)}</div>
);
/** The strip the characters stand on. */
export const Set = ({ children }: { children: ReactNode }) => <div className="set">{children}</div>;
const Cleo = ({ mood = 'happy' as Mood, wave = true }) => <div className="set"><Stander look={{ ...CLEO, board: wave ? 0 : 1 }} x={14} mood={mood} wave={wave} size={0.95} /></div>;

type Load = { data?: unknown; error?: ApiError; mutate: () => unknown };
type ScreenProps = {
  title: ReactNode; children: ReactNode; scene?: ReactNode; height?: number; needs?: Load[]; wide?: boolean; bare?: boolean; tabs?: [string, string][];
  event?: { id: number; name: string; my_role?: string }; club?: { id: number; name: string };
  /** Shown instead of the content when there's nothing yet: a sentence and one button. */
  empty?: { title: string; say: string; action?: ReactNode } | false | null;
};
/** Every screen but home: the bar, a headline, the strip of quad, then cards. Also draws the waiting, offline and empty states. */
export function Screen({ title, children, scene, height = 190, needs = [], wide, bare, tabs, event, club, empty }: ScreenProps) {
  const path = usePathname();
  const router = useRouter();
  const failed = needs.find((n) => n.error && n.data === undefined)?.error;
  const loading = !failed && needs.some((n) => n.data === undefined);
  const stale = needs.some((n) => n.error?.offline && n.data !== undefined);
  useEffect(() => {
    if (failed?.status === 401) router.replace(`/signin?next=${encodeURIComponent(path)}`);
  }, [failed, router, path]);
  const head = failed ? (failed.offline ? "You're offline" : failed.status === 404 ? "Can't find that" : failed.status === 403 ? 'Not yours to open' : 'That went wrong') : loading ? 'One moment' : empty ? empty.title : title;
  return (
    <div className="in">
      <div className="wrap head"><Bar event={event} club={club} /><h1 aria-live="polite">{head}</h1></div>
      <div className="quad" style={{ '--h': `${failed || loading || empty ? 190 : height}px` } as React.CSSProperties}>
        <div className="sky" /><div className="earth" />
        {failed ? <Cleo mood="flat" wave={false} /> : loading ? <Walkers /> : empty ? <Cleo /> : scene ?? <Cleo />}
      </div>
      <main className={`wrap ${wide ? 'l' : ''}`}>
        {failed ? <Panel><p className="big">{failed.message}</p><div className="acts"><Btn go onClick={() => needs.forEach((n) => n.mutate())}>Try again</Btn><Btn small href="/">Home</Btn></div></Panel>
          : loading ? <section className="panel" role="status" aria-label="Loading">{[80, 62, 71, 50].map((w) => <div key={w} className="sk" style={{ width: `${w}%` }} />)}</section>
          : empty ? <Panel><p className="big">{empty.say}</p>{empty.action && <div className="acts">{empty.action}</div>}</Panel>
          : <>
            {stale && <p className="banner span2" role="status"><Mark is="time" />You're offline. This is how things last stood.</p>}
            {tabs && <nav className="tabs span2" aria-label="Sections">{tabs.map(([t, h]) => <Link key={h} href={h} aria-current={path === h ? 'page' : undefined}>{t}</Link>)}</nav>}
            {children}
          </>}
      </main>
      {!bare && <Dock />}
    </div>
  );
}
export const Walkers = () => <div className="set">{['#FF9330', '#27A8FF', '#FF6FB1'].map((c, i) => <div key={c} className="px walk" style={{ top: 90, '--w': 'min(1140px,100vw)', animationDelay: `${-i * 1.33}s` } as React.CSSProperties}><Walker colour={c} /></div>)}</div>;
export { Bar };

export function Toaster() {
  const [t, close] = useToast();
  useEffect(() => setCalm(localStorage.getItem('cleo.calm') === '1' || matchMedia('(prefers-reduced-motion:reduce)').matches), []);
  return <div role="status">{t && <div className="panel toast"><span>{t.text}</span>{t.undo && <button className="link" onClick={() => { t.undo!(); close(); }}>Undo</button>}</div>}</div>;
}
