'use client';
import { type ApiError, CLEO, type Look, type Mood, type Spot, TABS, useLook, type Way, wayfind } from '@cleo/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Fragment, type ReactNode, useEffect, useState } from 'react';
import { ring, signOut, useLooks, useMe, useNews, useToast } from '@/lib/data';
import { isCalm, setCalm } from '@/lib/spring';
import { Btn, Figure, Mark, Panel, Switch, Walker } from './ui';

const ICONS = {
  home: <><path d="M3 12L14 4l11 8M6 11v13h16V11" /><path d="M11 24v-7h6v7" /></>,
  events: <path d="M4 7h20v17H4zM4 12h20M9 3v6M19 3v6" />,
  clubs: <><circle cx="10" cy="9" r="5" /><path d="M2 24c0-6 3-9 8-9s8 3 8 9M19 5a5 5 0 010 9M22 16c3 1 4 4 4 8" /></>,
  inbox: <path d="M4 21h20l-3-5v-5a7 7 0 00-14 0v5zM11 25h6" />,
  me: <><circle cx="14" cy="9" r="5.5" /><path d="M4 25c0-6 4-9 10-9s10 3 10 9" /></>,
};
const Icon = ({ is }: { is: keyof typeof ICONS }) => <svg viewBox="0 0 28 28" aria-hidden>{ICONS[is]}</svg>;

/** The same five places on every page. */
export function Dock() {
  const way = wayfind(usePathname());
  const { data: me } = useMe();
  useLooks(!!me);
  const unread = useNews(!!me, ring)?.unread ?? 0;
  const { push } = useRouter();
  useEffect(() => {
    const jump = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); push('/search'); } };
    addEventListener('keydown', jump);
    return () => removeEventListener('keydown', jump);
  }, [push]);
  return (
    <nav className="dock" aria-label="Main">
      {TABS.map(([name, icon, href], i) => (
        <Link key={name} href={href} className={`${i === 2 ? 'mid' : ''} ${way.tab === href ? 'on' : ''}`} aria-current={way.tab === href ? 'page' : undefined} aria-label={name === 'Inbox' && unread ? `Inbox, ${unread} new` : undefined}>
          <Icon is={icon} />{name}{name === 'Inbox' && !!unread && <b>{unread > 9 ? '9+' : unread}</b>}
        </Link>
      ))}
    </nav>
  );
}

/** The way back, then the sections of the event, the club or your own things. */
export function Bar({ way }: { way: Way }) {
  const path = usePathname();
  const last = way.crumbs.length - 1;
  return <>
    <nav className="bar" aria-label="Way back">
      {way.crumbs.length ? way.crumbs.map(([name, href], i) => <Fragment key={href}>{i > 0 && <i aria-hidden>/</i>}<Link href={href} className={i && i === last ? 'name' : 'up'}>{!i && <span aria-hidden>‹ </span>}{name}</Link></Fragment>) : <Link href="/campus">Cleo</Link>}
    </nav>
    {way.sections.length > 1 && <nav className="sections" aria-label="Sections">{way.sections.map((x) => <Link key={x.name} href={x.pages[0][1]} aria-current={x === way.section ? 'true' : undefined}>{x.name}</Link>)}</nav>}
    {(way.section?.pages.length ?? 0) > 1 && <nav className="tabs" aria-label={way.section!.name}>{way.section!.pages.map(([name, href]) => <Link key={href} href={href} aria-current={path === href ? 'page' : name !== 'Overview' && path.startsWith(`${href}/`) ? 'true' : undefined}>{name}</Link>)}</nav>}
  </>;
}

/** What belongs to this browser rather than to the person. */
export function Settings() {
  const [on, set] = useState(isCalm());
  return <Panel title="This device"><Switch on={on} set={(v) => { set(v); setCalm(v); localStorage.setItem('cleo.calm', v ? '1' : '0'); }}>Less movement</Switch><div className="acts"><Btn onClick={signOut}>Sign out</Btn></div></Panel>;
}

/** Someone standing on the strip of ground. x is a percentage of its width. */
type StanderProps = { look: Look; x: number; name?: string; note?: string; mood?: Mood; wave?: boolean; size?: number };
export function Stander({ look, x, name, note, mood, wave, size = 0.9 }: StanderProps) {
  return <>
    <div className={`per ${wave ? 'wave' : ''}`} style={{ left: `${x}%`, transform: `translateY(${136 - 126 * size}px) scale(${size})` }}><Figure look={look} mood={mood} /></div>
    {name && <span className="who" style={{ left: `${x}%`, top: 149 }}>{name}{note && <small>{note}</small>}</span>}
  </>;
}
/** A real person, however they've chosen to look. */
export const Person = ({ id, ...p }: Omit<StanderProps, 'look'> & { id: number }) => <Stander {...p} look={useLook(id)} />;
export const Crowd = ({ people }: { people: { id: number; name: string; note?: string }[] }) => (
  <div className="set">{people.slice(0, 5).map((p, i, all) => <Person key={p.id} id={p.id} x={(100 / all.length) * (i + 0.5)} name={p.name.split(' ')[0]} note={p.note} wave={!i} size={all.length > 3 ? 0.75 : 0.9} />)}</div>
);
/** The strip the characters stand on. */
export const Set = ({ children }: { children: ReactNode }) => <div className="set">{children}</div>;
const Cleo = ({ mood = 'happy' as Mood, wave = true }) => <div className="set"><Stander look={{ ...CLEO, board: wave ? 0 : 1 }} x={14} mood={mood} wave={wave} size={0.95} /></div>;

type Load = { data?: unknown; error?: ApiError; mutate: () => unknown };
type ScreenProps = {
  title: ReactNode; children: ReactNode; scene?: ReactNode; height?: number; needs?: Load[]; wide?: boolean; bare?: boolean; event?: Spot; club?: Spot;
  /** Shown instead of the content when there's nothing yet: a sentence and one button. */
  empty?: { title: string; say: string; action?: ReactNode } | false | null;
};
/** Every screen but an event's overview: where you are, the page's name, how things stand, then cards. Also draws the waiting, offline and empty states. */
export function Screen({ title, children, scene, height = 190, needs = [], wide, bare, event, club, empty }: ScreenProps) {
  const path = usePathname();
  const { data: me } = useMe();
  const way = wayfind(path, { event, club, student: !me || me.campus_role === 'student' });
  const router = useRouter();
  const failed = needs.find((n) => n.error && n.data === undefined)?.error;
  const loading = !failed && needs.some((n) => n.data === undefined);
  const stale = needs.some((n) => n.error?.offline && n.data !== undefined);
  useEffect(() => {
    if (failed?.status === 401) router.replace(`/signin?next=${encodeURIComponent(path)}`);
  }, [failed, router, path]);
  const head = failed ? (failed.offline ? "You're offline" : failed.status === 404 ? "Can't find that" : failed.status === 403 ? 'Not yours to open' : 'That went wrong') : loading ? 'One moment' : empty ? empty.title : title;
  // Inside a section the page's own name stays put and the news goes under it.
  const h = way.section && !way.front && (!scene || failed || loading || empty) ? 0 : failed || loading || empty ? 190 : height; // 0 leaves the strip out
  return (
    <div className="in">
      <div className="wrap head">{bare ? <div className="bar"><Link href="/campus">Cleo</Link></div> : <Bar way={way.front ? { ...way, crumbs: way.crumbs.slice(0, 1) } : way} />}<h1 aria-live={way.page ? undefined : 'polite'}>{way.page ?? head}</h1>{way.page && head !== way.page && <p className="sub" aria-live="polite">{head}</p>}</div>
      {!!h && <div className="quad" style={{ '--h': `${h}px` } as React.CSSProperties}>
        <div className="sky" /><div className="earth" />
        {failed ? <Cleo mood="flat" wave={false} /> : loading ? <Walkers /> : empty ? <Cleo /> : scene ?? <Cleo />}
      </div>}
      <main className={`wrap ${wide ? 'l' : ''}`}>
        {failed ? <Panel><p className="big">{failed.message}</p><div className="acts"><Btn go onClick={() => needs.forEach((n) => n.mutate())}>Try again</Btn><Btn small href="/">Home</Btn></div></Panel>
          : loading ? <section className="panel" role="status" aria-label="Loading">{[80, 62, 71, 50].map((w) => <div key={w} className="sk" style={{ width: `${w}%` }} />)}</section>
          : empty ? <Panel><p className="big">{empty.say}</p>{empty.action && <div className="acts">{empty.action}</div>}</Panel>
          : <>
            {stale && <p className="banner span2" role="status"><Mark is="time" />You're offline. This is how things last stood.</p>}
            {children}
          </>}
      </main>
      {!bare && <Dock />}
    </div>
  );
}
export const Walkers = () => <div className="set">{['#FF9330', '#27A8FF', '#FF6FB1'].map((c, i) => <div key={c} className="px walk" style={{ top: 90, '--w': 'min(1140px,100vw)', animationDelay: `${-i * 1.33}s` } as React.CSSProperties}><Walker colour={c} /></div>)}</div>;

export function Toaster() {
  const [t, close] = useToast();
  useEffect(() => setCalm(localStorage.getItem('cleo.calm') === '1' || matchMedia('(prefers-reduced-motion:reduce)').matches), []);
  return <div role="status">{t && <div className="panel toast"><span>{t.text}</span>{t.undo && <button className="link" onClick={() => { t.undo!(); close(); }}>{t.label}</button>}</div>}</div>;
}
