'use client';
import { plural, type Replay, rupees, type Status, time, when } from '@cleo/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Good, Mark, More, None, Oops, Panel, Row, Rows, TextLink, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Report = {
  lessons: string; numbers: Record<'registered' | 'came' | 'tasks' | 'tasks_done' | 'tasks_late' | 'volunteers' | 'volunteer_hours' | 'spent' | 'planned_spend', number>;
  late: { title: string; minutes: number }[]; problems: { id: number; title: string; status: string; fix: string | null; minutes: number | null }[];
};
const look = (to: string): Status => (['completed', 'resolved', 'done', 'approved', 'accepted', 'confirmed', 'active', 'waived'].includes(to) ? 'ok' : ['blocked', 'no_show', 'reported', 'declined', 'expired', 'reopened', 'failed'].includes(to) ? 'bad' : 'time');

export default function Notes() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Replay>(`/events/${id}/replay`);
  useLive(id);
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const inside = manage || event.data?.my_role === 'faculty';
  const steps = read.data?.steps ?? [];
  const [pos, setPos] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const at = Math.min(pos ?? steps.length - 1, steps.length - 1);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!playing) return;
    if (at >= steps.length - 1) return setPlaying(false);
    const t = setTimeout(() => setPos(at + 1), 700);
    return () => clearTimeout(t);
  }, [playing, at, steps.length]);
  useEffect(() => { // keep the current line in view inside the list, without moving the page
    const li = list.current?.children[0] && list.current.querySelector<HTMLElement>('[aria-current]');
    if (li && list.current) list.current.scrollTop = li.offsetTop - list.current.offsetTop - 80;
  }, [at]);
  // Replaying the recorded changes from the start gives every job's state at that moment.
  const { states, names } = useMemo(() => {
    const names = new Map(read.data?.tasks.map((t) => [t.id, t.title]));
    const states = new Map<number, string>();
    for (const s of steps.slice(0, at + 1)) if (s.entity === 'task') states.set(s.entity_id, s.to);
    return { states, names };
  }, [read.data, steps, at]);
  const now = steps[at];
  const recent = [...new Set(steps.slice(0, at + 1).filter((s) => s.entity === 'task').reverse().map((s) => s.entity_id))].slice(0, 4);
  const shown = [...new Set([...recent, ...(read.data?.tasks.map((t) => t.id) ?? [])])].slice(0, 5).sort((a, b) => a - b);
  const go = (n: number) => { setPlaying(false); setPos(n); };
  const window = steps.slice(Math.max(0, at - 40), at + 41);
  return (
    <Screen title={event.data?.status === 'live' ? 'How it’s going' : 'How it went'} event={event.data} needs={[event, read]}
      empty={read.data && !steps.length && { title: 'Nothing to look back on', say: 'Every change to this event shows up here so you can replay it.', action: <Btn go href={`/events/${id}/plan`}>Open the plan</Btn> }}
      scene={shown.length > 1 ? <Bunting poles={shown.map((t) => ({ name: (names.get(t) ?? '').split(' ').slice(0, 2).join(' '), is: states.has(t) ? look(states.get(t)!) : 'time' }))} /> : undefined}>
      <Panel title={now && time(now.at)}>
        {now && <><p className="big" aria-live="polite" style={{ minHeight: '2.8em' }}>{now.summary}</p><small>{now.actor}, {when(now.at)}</small></>}
        <input type="range" min={0} max={steps.length - 1} value={at} aria-label="Replay the event" aria-valuetext={now && `${time(now.at)}, ${now.summary}`} onChange={(e) => go(Number(e.target.value))} />
        <div className="ends"><span>{steps[0] && when(steps[0].at)}</span><span>{steps.at(-1) && when(steps.at(-1)!.at)}</span></div>
        <Acts><Btn onClick={() => { if (playing) return setPlaying(false); if (at >= steps.length - 1) setPos(0); setPlaying(true); }}>{playing ? 'Pause' : 'Play it back'}</Btn></Acts>
        <ul className="rows log" ref={list} style={{ marginTop: 14, maxHeight: 380, overflow: 'auto' }}>{window.map((s) => { const n = steps.indexOf(s); return <li key={s.id} className={n > at ? 'later' : ''} aria-current={n === at || undefined}><button onClick={() => go(n)}><time>{time(s.at)}</time><span><b>{s.summary}</b><small>{s.actor}</small></span><span className="tag"><Mark is={look(s.to)} /></span></button></li>; })}</ul>
      </Panel>
      {inside ? <Learned id={id} manage={manage} status={event.data!.status} club={event.data!.club.id} /> : <Panel><p className="big">Organisers write the lessons here once it's over.</p></Panel>}
    </Screen>
  );
}

function Learned({ id, manage, status, club }: { id: number; manage: boolean; status: string; club: number }) {
  const read = useApi<Report>(`/events/${id}/report`);
  const audit = useApi<{ id: number; at: string; action: string; reason: string; actor: string }[]>(`/events/${id}/audit`);
  const [lessons, setLessons] = useState<string | null>(null);
  const { act, error, busy } = useAct();
  const r = read.data;
  if (!r) return <Panel><div className="sk" /><div className="sk" /></Panel>;
  const n = r.numbers;
  const over = ['wrap_up', 'closed'].includes(status);
  return (
    <div className="stack">
      <Panel title="In numbers">
        <div className="nums"><div><b>{n.came}</b>came, {n.registered} signed up</div><div><b>{n.tasks_done}/{n.tasks}</b>jobs done, {n.tasks_late} late</div><div><b>{n.volunteer_hours}</b>hours from {plural(n.volunteers, 'person', 'people')}</div></div>
        <p style={{ marginTop: 12 }}>{rupees(n.spent)} spent of {rupees(n.planned_spend)} planned. <TextLink href={`/events/${id}/money`}>Open money</TextLink></p>
        {!!r.late.length && <Why items={r.late.slice(0, 4).map((l) => ['time', `${l.title} finished ${l.minutes} min late`])} />}
        {!!r.problems.length && <><h2 style={{ marginTop: 18 }}>What went wrong</h2><Rows>{r.problems.map((p) => <Row key={p.id} title={p.title} detail={p.fix ? `${p.fix}.${p.minutes !== null ? ` Took ${p.minutes} min` : ''}` : p.status === 'resolved' ? 'Fixed by hand' : 'Not fixed'} end={<TextLink href={`/events/${id}/incidents/${p.id}`}>Open</TextLink>} />)}</Rows></>}
      </Panel>
      <Panel title="Worth passing on">
        {manage ? <><Field label="What should next year's team know?" area value={lessons ?? r.lessons} set={setLessons} maxLength={5000} placeholder="Keep a second sound person on standby." />
          <Oops>{error}</Oops>
          <Acts><Btn aria-busy={busy} disabled={lessons === null || lessons === r.lessons} onClick={() => act(() => api.patch(`/events/${id}`, { lessons }), 'Saved')}>Save</Btn>
            {over && <Btn go aria-busy={busy} onClick={() => act(() => api.post(`/events/${id}/runbook`), () => toast("Kept. Next year's plan can start from it"))}>Keep for next year</Btn>}</Acts>
          {!over && <small style={{ marginTop: 10 }}>Once the event is wrapping up, you can keep its jobs, real timings and lessons for next year.</small>}</> : <p className="big">{r.lessons || 'Nothing written yet.'}</p>}
        <TextLink href={`/clubs/${club}/memory`}>Everything the club remembers</TextLink>
      </Panel>
      <Panel><More label="On the record">{audit.data?.length ? <Rows>{audit.data.map((a) => <Row key={a.id} lead={<time>{time(a.at)}</time>} title={a.reason} detail={`${a.actor}, ${a.action.replace(/_/g, ' ')}`} />)}</Rows> : <None>No overrides or access changes on this event.</None>}<Good>These entries can't be edited or deleted.</Good></More></Panel>
    </div>
  );
}
