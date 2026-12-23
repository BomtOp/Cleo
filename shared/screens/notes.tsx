'use client';
import { plural, type Replay, rupees, type Status, time, when } from '@cleo/shared';
import { useEffect, useMemo, useState } from 'react';
import { LogList } from '@/components/log-list';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Good, H2, More, None, Nums, Oops, P, Panel, Row, Rows, Sk, Slider, Small, Stack, TextLink, Time, Why } from '@/components/ui';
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
  useEffect(() => {
    if (!playing) return;
    if (at >= steps.length - 1) return setPlaying(false);
    const t = setTimeout(() => setPos(at + 1), 700);
    return () => clearTimeout(t);
  }, [playing, at, steps.length]);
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
  return (
    <Screen title={event.data?.status === 'live' ? 'How it’s going' : 'How it went'} event={event.data} needs={[event, read]}
      empty={read.data && !steps.length && { title: 'Nothing to look back on', say: 'Every change to this event shows up here so you can replay it.', action: <Btn go href={`/events/${id}/plan`}>Open the plan</Btn> }}
      scene={shown.length > 1 ? <Bunting poles={shown.map((t) => ({ name: (names.get(t) ?? ''), is: states.has(t) ? look(states.get(t)!) : 'time' }))} /> : undefined}>
      <Panel title={now && time(now.at)}>
        {now && <><Big>{now.summary}</Big><Small>{now.actor}, {when(now.at)}</Small></>}
        <Slider label="Replay the event" say={now ? `${time(now.at)}, ${now.summary}` : ''} min={0} max={steps.length - 1} step={1} value={at} set={go} ends={[steps[0] ? when(steps[0].at) : '', steps.length ? when(steps.at(-1)!.at) : '']} />
        <Acts><Btn onClick={() => { if (playing) return setPlaying(false); if (at >= steps.length - 1) setPos(0); setPlaying(true); }}>{playing ? 'Pause' : 'Play it back'}</Btn></Acts>
        <LogList lines={steps.slice(Math.max(0, at - 40), at + 41).map((s, i) => { const n = Math.max(0, at - 40) + i; return { id: s.id, n, at: s.at, title: s.summary, who: s.actor, mark: look(s.to) }; })} current={at} go={go} />
      </Panel>
      {inside ? <Learned id={id} manage={manage} status={event.data!.status} club={event.data!.club.id} /> : <Panel><Big>Organisers write the lessons here once it's over.</Big></Panel>}
    </Screen>
  );
}

function Learned({ id, manage, status, club }: { id: number; manage: boolean; status: string; club: number }) {
  const read = useApi<Report>(`/events/${id}/report`);
  const audit = useApi<{ id: number; at: string; action: string; reason: string; actor: string }[]>(`/events/${id}/audit`);
  const [lessons, setLessons] = useState<string | null>(null);
  const { act, error, busy } = useAct();
  const r = read.data;
  if (!r) return <Panel><Sk /><Sk /></Panel>;
  const n = r.numbers;
  const over = ['wrap_up', 'closed'].includes(status);
  return (
    <Stack>
      <Panel title="In numbers">
        <Nums items={[[n.came, `came, ${n.registered} signed up`], [`${n.tasks_done}/${n.tasks}`, `jobs done, ${n.tasks_late} late`], [n.volunteer_hours, `hours from ${plural(n.volunteers, 'person', 'people')}`]]} />
        <P>{rupees(n.spent)} spent of {rupees(n.planned_spend)} planned. <TextLink href={`/events/${id}/money`}>Open money</TextLink></P>
        {!!r.late.length && <Why items={r.late.slice(0, 4).map((l) => ['time', `${l.title} finished ${l.minutes} min late`])} />}
        {!!r.problems.length && <><H2>What went wrong</H2><Rows>{r.problems.map((p) => <Row key={p.id} title={p.title} detail={p.fix ? `${p.fix}.${p.minutes !== null ? ` Took ${p.minutes} min` : ''}` : p.status === 'resolved' ? 'Fixed by hand' : 'Not fixed'} end={<TextLink href={`/events/${id}/incidents/${p.id}`}>Open</TextLink>} />)}</Rows></>}
      </Panel>
      <Panel title="Worth passing on">
        {manage ? <><Field label="What should next year's team know?" area value={lessons ?? r.lessons} set={setLessons} maxLength={5000} placeholder="Keep a second sound person on standby." />
          <Oops>{error}</Oops>
          <Acts><Btn busy={busy} disabled={lessons === null || lessons === r.lessons} onClick={() => act(() => api.patch(`/events/${id}`, { lessons }), 'Saved')}>Save</Btn>
            {over && <Btn go busy={busy} onClick={() => act(() => api.post(`/events/${id}/runbook`), () => toast("Kept. Next year's plan can start from it"))}>Keep for next year</Btn>}</Acts>
          {!over && <Small>Once the event is wrapping up, you can keep its jobs, real timings and lessons for next year.</Small>}</> : <Big>{r.lessons || 'Nothing written yet.'}</Big>}
        <TextLink href={`/clubs/${club}/memory`}>Everything the club remembers</TextLink>
      </Panel>
      <Panel><More label="On the record">{audit.data?.length ? <Rows>{audit.data.map((a) => <Row key={a.id} lead={<Time>{time(a.at)}</Time>} title={a.reason} detail={`${a.actor}, ${a.action.replace(/_/g, ' ')}`} />)}</Rows> : <None>No overrides or access changes on this event.</None>}<Good>These entries can't be edited or deleted.</Good></More></Panel>
    </Stack>
  );
}
