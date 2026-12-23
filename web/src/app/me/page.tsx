'use client';
import { away, first, lookFor, plural, type Passport, type Shift, status, time, timeFull, when } from '@cleo/shared';
import { useEffect, useRef, useState } from 'react';
import { PeopleSearch } from '@/components/people-search';
import { Screen, Stander } from '@/components/screen';
import { Acts, Btn, Field, More, None, Oops, Panel, Row, Rows, Tag, TextLink, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useMe } from '@/lib/data';
import { drag, isCalm, project, Spring } from '@/lib/spring';

type Swap = { id: number; from: string; reason: string; task: string; starts_at: string; ends_at: string };

export default function MyShifts() {
  const me = useMe();
  const read = useApi<Shift[]>('/me/shifts');
  const swaps = useApi<Swap[]>('/me/swaps');
  const pass = useApi<Passport>('/me/passport');
  const { act, error, busy } = useAct();
  const all = read.data ?? [];
  const offers = all.filter((s) => s.status === 'offered');
  const now = all.filter((s) => s.status === 'active');
  const later = all.filter((s) => s.status === 'accepted' && +new Date(s.ends_at) > Date.now());
  const next = now[0] ?? later[0];
  const title = offers.length ? 'Can you do this?' : now.length ? "You're checked in" : later.length ? `Next: ${later[0].task.title}` : swaps.data?.length ? 'Can you swap?' : 'No shifts yet';
  return (
    <Screen title={title} needs={[me, read, swaps, pass]} scene={me.data && <div className="set"><Stander look={lookFor(me.data.id)} x={18} name={first(me.data.name)} wave={!!offers.length} /></div>}>
      <div className="stack">
        {offers.map((s, i) => <Offer key={s.id} s={s} go={!i} />)}
        {swaps.data?.map((s) => <Panel key={s.id} title={`${first(s.from)} asks for a swap`}><p className="big">{s.task}, {time(s.starts_at)} to {timeFull(s.ends_at)}.</p>{s.reason && <p>“{s.reason}”</p>}<small>An organiser has the last word.</small><Oops>{error}</Oops>
          <Acts><Btn small aria-busy={busy} onClick={() => act(() => api.post(`/swaps/${s.id}/answer`, { accept: false }), `${first(s.from)} keeps it`)}>Can't</Btn><Btn go={!offers.length} aria-busy={busy} onClick={() => act(() => api.post(`/swaps/${s.id}/answer`, { accept: true }), 'Thanks. Waiting for an organiser')}>I'll take it</Btn></Acts></Panel>)}
        {[...now, ...later].map((s) => <Mine key={s.id} s={s} go={!offers.length && !swaps.data?.length && s === next} />)}
        {!all.length && !swaps.data?.length && <Panel><p className="big">Say when you're free and what you're good at. Organisers will ask you.</p><Acts><Btn go href="/me/profile">Set my hours</Btn></Acts></Panel>}
      </div>
      <div className="stack">
        <Panel title="You"><Rows><Row title="Free times and skills" detail="What organisers see when they need someone" end={<TextLink href="/me/profile">Edit</TextLink>} /><Row title="Tickets" detail="Your QR for the door" end={<TextLink href="/me/tickets">Open</TextLink>} />
          <Row title={pass.data?.events ? `${plural(pass.data.events, 'event')}, ${pass.data.hours} hours` : 'Your record'} detail="Proof of what you've done, for your CV" end={<TextLink href="/me/passport">Open</TextLink>} /></Rows></Panel>
      </div>
    </Screen>
  );
}

/** An offer you can answer with buttons, or by flicking the card: right for yes, left for no. */
function Offer({ s, go }: { s: Shift; go: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  const { act, error, busy } = useAct();
  const answer = (accept: boolean) => act(() => api.post(`/shifts/${s.id}/answer`, { accept }), accept ? "You're on it" : 'No problem. They will ask someone else');
  const latest = useRef(answer);
  latest.current = answer;
  useEffect(() => {
    const el = card.current!;
    const spring = new Spring(0, (x) => { el.style.transform = `translateX(${x}px) rotate(${x / 60}deg)`; });
    let from = 0;
    const stop = drag(el, {
      sideways: true, start: () => { from = spring.x; spring.hold(); },
      move: (dx) => spring.set(from + dx),
      end: (v) => {
        const to = project(spring.x, v);
        if (Math.abs(to) < el.offsetWidth * 0.4) return spring.to(0, v);
        spring.to(Math.sign(to) * innerWidth, v);
        setTimeout(() => latest.current(to > 0).then((r) => r === undefined && spring.to(0)), isCalm() ? 0 : 240);
      },
    });
    return () => { stop(); spring.hold(); };
  }, []);
  return <div ref={card} style={{ touchAction: 'pan-y', cursor: 'grab' }}><Panel title={s.task.title}>
    <p className="big">{when(s.starts_at)} to {timeFull(s.ends_at)}, {s.event.name}.</p>{s.task.description && <p>{s.task.description}</p>}
    <Why items={[['ok', 'Fits your free time and nothing else you said yes to'], ...(s.offer_expires_at ? [['time', `Answer by ${timeFull(s.offer_expires_at)}, then they ask someone else`] as ['time', string]] : [])]} />
    <Oops>{error}</Oops><Acts><Btn small aria-busy={busy} onClick={() => answer(false)}>Can't do it</Btn><Btn go={go} aria-busy={busy} onClick={() => answer(true)}>I'll do it</Btn></Acts></Panel></div>;
}

function Mine({ s, go }: { s: Shift; go: boolean }) {
  const { act, error, busy } = useAct();
  const [why, setWhy] = useState('');
  const here = s.status === 'active';
  const [mark, word] = status('task', s.task.status);
  const job = (to: string, said: string, reason = '') => act(() => api.post(`/events/${s.event.id}/tasks/${s.task.id}/status`, { to, reason }), said);
  return <Panel title={<span className="flex">{s.task.title} <Tag is={mark}>{word}</Tag></span>}>
    <p className="big">{when(s.starts_at)} to {timeFull(s.ends_at)}.</p><p>{s.event.name}{s.task.team && `, ${s.task.team} team`}. {s.task.description}</p>
    {here && <small>You checked in {away(s.checked_in_at!)}.</small>}<Oops>{error}</Oops>
    {!here ? <Acts><Btn go={go} aria-busy={busy} onClick={() => act(() => api.post(`/shifts/${s.id}/check-in`), "They can see you're here")}>I'm here</Btn></Acts>
      : <Acts>{s.task.status === 'in_progress' ? <Btn go={go} aria-busy={busy} onClick={() => job('completed', 'Done. Nice work')}>It's done</Btn> : ['accepted', 'blocked', 'reopened'].includes(s.task.status) && <Btn go={go} aria-busy={busy} onClick={() => job('in_progress', 'Under way')}>Start the job</Btn>}</Acts>}
    {here && s.task.status === 'in_progress' && <More label="I'm stuck"><Field label="What's stopping you?" value={why} set={setWhy} maxLength={300} /><Acts><Btn disabled={!why.trim()} onClick={() => job('blocked', 'The organisers know', why)}>Tell them</Btn></Acts></More>}
    {!here && <More label="I need a swap"><Field label="Why?" value={why} set={setWhy} maxLength={300} /><PeopleSearch label="Who could take it?" action="Ask" pick={(p) => act(() => api.post(`/shifts/${s.id}/swap`, { to_user_id: p.id, reason: why }), () => toast(`Asked ${first(p.name)}. It's still yours until they and an organiser agree`))} /></More>}
  </Panel>;
}
