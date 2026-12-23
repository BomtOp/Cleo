'use client';
import { cap, INK, type Kit, type Resource, status, time, timeFull } from '@cleo/shared';
import { useEffect, useRef, useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Btn, More, None, Oops, Panel, Row, Rows, Tag, TextBtn, Why, Field } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent, useLive, useMe } from '@/lib/data';
import { useId } from '@/lib/route';
import { clamp, drag, rub, Spring } from '@/lib/spring';

const Q = 15 * 6e4;
const ms = (t: string) => +new Date(t);
const art = (r: Resource) => (r.kind === 'venue' ? '<path d="M6 30L36 8l30 22v34H6z" fill="#fff"/><path d="M28 64V44h16v20z" fill="#27A8FF"/>'
  : /project|screen/.test(r.category) ? '<path d="M8 26h56v30H8z" fill="#fff"/><circle cx="48" cy="41" r="10" fill="#27A8FF"/><path d="M16 36h14M16 44h14M16 56v8M56 56v8"/>'
  : /sound|speaker|audio|mic/.test(r.category) ? '<path d="M8 12h24v52H8zM40 12h24v52H40z" fill="#fff"/><circle cx="20" cy="46" r="8" fill="#27A8FF"/><circle cx="52" cy="46" r="8" fill="#27A8FF"/><circle cx="20" cy="26" r="4"/><circle cx="52" cy="26" r="4"/>'
  : /camera/.test(r.category) ? '<path d="M8 22h12l5-8h22l5 8h12v38H8z" fill="#fff"/><circle cx="36" cy="40" r="12" fill="#27A8FF"/>'
  : '<path d="M8 26h56v36H8zM26 26V14h20v12" fill="#fff"/><path d="M8 42h56M32 38h8v8h-8z" fill="#27A8FF"/>');

export default function KitPage() {
  const id = useId();
  const event = useEvent(id);
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const me = useMe();
  useLive(id);
  const [pick, setPick] = useState<number | null>(null);
  const { act, error } = useAct();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const k = kit.data;
  const working = k?.resources.filter((r) => r.status === 'ok') ?? [];
  const r = k?.resources.find((x) => x.id === pick) ?? working.find((x) => x.kind === 'equipment') ?? working[0];
  const shelf = r ? [r, ...working.filter((x) => x.id !== r.id && x.category !== r.category)].slice(0, 4) : [];
  const broken = k?.resources.filter((x) => x.status !== 'ok') ?? [];
  const over = ['closed', 'cancelled'].includes(event.data?.status ?? '');
  return (
    <Screen height={196} title={manage && !over ? 'Book some kit' : 'Kit and rooms'} event={event.data} needs={[event, kit, me]}
      empty={k && !k.resources.length && { title: 'Bare shelves', say: 'Add what your club owns, even the extension leads. Other clubs can then ask to borrow it.', action: <Btn go href={`/clubs/${event.data?.club.id}/assets`}>Add your first item</Btn> }}
      scene={<div className="set">{shelf.map((x, i) => <button key={x.id} type="button" className="thing" style={{ left: `calc(${(100 / shelf.length) * (i + 0.5)}% - 48px)`, height: 150, paddingTop: 29 }} aria-pressed={x.id === r?.id} onClick={() => setPick(x.id)}>
        <svg viewBox="0 0 72 72" fill="none" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden style={{ transform: x.id === r?.id ? 'scale(1.22)' : 'none', transformOrigin: '50% 90%', transition: 'transform .28s cubic-bezier(.3,1.5,.5,1)' }} dangerouslySetInnerHTML={{ __html: art(x) }} /><span>{x.name}</span></button>)}</div>}>
      {r && event.data && <Lane key={r.id} id={id} r={r} kit={k!} start={ms(event.data.starts_at)} end={ms(event.data.ends_at)} can={manage && !over}
        choose={<Field label="Room or item" value={r.id} set={(v) => setPick(Number(v))} options={k!.resources.map((x) => [x.id, `${x.name}${x.status === 'ok' ? '' : ' (broken)'}, ${x.owner}`])} />} />}
      <div className="stack">
        <Panel title="Yours for this event">{k?.bookings.length ? <Rows>{k.bookings.map((b) => { const [s, w] = status('other', b.status); return <Row key={b.id} title={b.resource.name} detail={`${time(b.starts_at)} to ${timeFull(b.ends_at)}, from ${b.resource.owner}`} end={<Tag is={b.resource.status === 'ok' ? s : 'bad'}>{b.resource.status === 'ok' ? w : 'Broken'}</Tag>}>
          {b.status !== 'rejected' && <span style={{ display: 'flex', gap: 18 }}>{manage && <TextBtn onClick={() => act(() => api.del(`/events/${id}/bookings/${b.id}`), `${b.resource.name} is free again`)}>Give it back</TextBtn>}
            {me.data?.campus_role === 'admin' && <Override booking={b.id} name={b.resource.name} />}</span>}</Row>; })}</Rows> : <None>Nothing booked yet.</None>}<Oops>{error}</Oops></Panel>
        {(!!k?.watch.length || !!broken.length) && <Panel title="Watch out"><Why items={[...(k?.watch.map((w): ['time', string] => ['time', w.text]) ?? []), ...broken.map((b): ['bad', string] => ['bad', `${b.name} is broken`])]} />
          {manage && broken.map((b) => <TextBtn key={b.id} onClick={() => act(() => api.post(`/events/${id}/resources/${b.id}/status`, { status: 'ok' }), `${b.name} works again`)}>{b.name} works again</TextBtn>)}</Panel>}
      </div>
    </Screen>
  );
}

function Lane({ id, r, kit, start, end, can, choose }: { id: number; r: Resource; kit: Kit; start: number; end: number; can: boolean; choose: React.ReactNode }) {
  const from = Math.floor((start - 2 * 36e5) / Q) * Q;
  const to = Math.ceil((end + 36e5) / Q) * Q;
  const [long, setLong] = useState(90);
  const len = Math.min(long * 6e4, to - from);
  const taken = kit.busy.filter((b) => b.resource_id === r.id);
  const hit = (t: number) => taken.find((b) => t < ms(b.ends_at) && t + len > ms(b.starts_at));
  const free = (t: number) => { let best: number | null = null; for (let x = from; x <= to - len; x += Q) if (!hit(x) && (best === null || Math.abs(x - t) < Math.abs(best - t))) best = x; return best; };
  const [at, setAt] = useState(() => free(Math.max(start, Math.ceil(Date.now() / Q) * Q)) ?? from);
  const clash = hit(at);
  const near = clash ? free(at) : null;
  const { act, error, busy, clear } = useAct();
  const bar = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(undefined);
  const now = useRef({ at, free, setAt, hit, clear });
  now.current = { at, free, setAt, hit, clear };
  const pct = (t: number) => ((t - from) / (to - from)) * 100;
  const words = (t: number) => `${time(new Date(t))} to ${timeFull(new Date(t + len))}`;
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const full = () => el.parentElement!.clientWidth;
    const px = (t: number) => ((t - from) / (to - from)) * full();
    const sp = (spring.current = new Spring(px(now.current.at), (x) => { el.style.transform = `translateX(${x}px)`; }, 'drop'));
    sp.set(sp.x);
    let x0 = 0;
    const stop = drag(el, {
      sideways: true, start: () => { x0 = sp.x; sp.hold(); now.current.clear(); },
      move: (dx) => { const hi = full() - el.offsetWidth; let x = x0 + dx; if (x < 0) x = rub(x, 80); if (x > hi) x = hi + rub(x - hi, 80); sp.set(x); now.current.setAt(clamp(from + Math.round(((x / full()) * (to - from)) / Q) * Q, from, to - len)); },
      end: (v) => { const t = now.current.hit(now.current.at) ? now.current.free(now.current.at) ?? now.current.at : now.current.at; now.current.setAt(t); sp.to(px(t), v); },
    });
    const resize = () => sp.set(px(now.current.at));
    addEventListener('resize', resize);
    return () => { stop(); sp.hold(); removeEventListener('resize', resize); };
  }, [from, to, len]);
  const go = (t: number) => { setAt(t); clear(); spring.current?.to((pct(t) / 100) * bar.current!.parentElement!.clientWidth); };
  return (
    <Panel title={r.name}>
      {choose}
      <p style={{ margin: '10px 0 0' }}>{[cap(r.category.replace(/_/g, ' ')), r.capacity && `fits ${r.capacity}`, r.location].filter(Boolean).join(', ')}. {r.owner === 'Campus' ? 'Booked straight away.' : `${r.owner} has to say yes.`}</p>
      <div className="lane">
        {taken.map((b) => <div key={b.id} className="taken" title={`${b.club}, ${time(b.starts_at)} to ${timeFull(b.ends_at)}`} style={{ left: `${clamp(pct(ms(b.starts_at)), 0, 100)}%`, width: `${clamp(pct(ms(b.ends_at)), 0, 100) - clamp(pct(ms(b.starts_at)), 0, 100)}%` }}>{b.mine ? 'You' : b.club}</div>)}
        {can && r.status === 'ok' && <div ref={bar} className={`mine ${clash ? 'bad' : ''}`} tabIndex={0} role="slider" aria-label="Your booking start time" aria-valuemin={0} aria-valuemax={(to - len - from) / Q} aria-valuenow={(at - from) / Q} aria-valuetext={`${words(at)}${clash ? `, taken by ${clash.club}` : ''}`}
          style={{ width: `${(len / (to - from)) * 100}%` }} onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); go(clamp(at + d * Q, from, to - len)); } }}>New</div>}
      </div>
      <div className="ends" style={{ marginTop: 6 }}><span>{timeFull(new Date(from))}</span><span>{timeFull(new Date(to))}</span></div>
      {can && (r.status !== 'ok' ? <p className="big">This is out of service, so nobody can book it.</p> : <>
        <Field label="For how long?" value={long} set={(v) => { setLong(Number(v)); clear(); }} options={[[30, '30 minutes'], [60, '1 hour'], [90, '1 and a half hours'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']]} />
        <p className="big" aria-live="polite" style={{ marginTop: 12 }}>{clash ? `${clash.mine ? 'You already have' : `${clash.club} has`} it until ${timeFull(clash.ends_at)}. ${near !== null ? `The nearest free slot is ${words(near)}.` : 'There is no free slot that long.'}` : `Free from ${words(at)}.`}</p>
        <Oops>{error}</Oops>
        <Acts>{clash ? <Btn go disabled={near === null} onClick={() => near !== null && go(near)}>{near === null ? 'Nothing free' : `Take ${words(near)}`}</Btn>
          : <Btn go aria-busy={busy} onClick={() => act((key) => api.post(`/events/${id}/bookings`, { resource_id: r.id, starts_at: new Date(at).toISOString(), ends_at: new Date(at + len).toISOString() }, key), (b: { status: string }) => toast(b.status === 'confirmed' ? `${r.name} is yours, ${words(at)}` : `Asked ${r.owner}`))}>{r.owner === 'Campus' ? 'Book' : 'Ask for'} {words(at)}</Btn>}</Acts></>)}
    </Panel>
  );
}

function Override({ booking, name }: { booking: number; name: string }) {
  const [why, setWhy] = useState('');
  const { act, error, busy } = useAct();
  return <More label="Take it back for the campus"><Field label="Why?" value={why} set={setWhy} hint="The organisers see this, and it goes on the record." maxLength={300} /><Oops>{error}</Oops><Acts><Btn aria-busy={busy} disabled={why.trim().length < 5} onClick={() => act(() => api.post(`/bookings/${booking}/override`, { reason: why }), `${name} is free again`)}>Take it back</Btn></Acts></More>;
}
