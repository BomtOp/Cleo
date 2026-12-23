'use client';
import { type Crew, KINDS, type Kit, type Plan, plural, type RunItem, time, waitsOn } from '@cleo/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Good, More, None, Oops, Panel, Pick, Picks, Row, Rows, Switch, Tag } from '@/components/ui';
import { api, useAct, useApi, useEvent, useMe } from '@/lib/data';
import { useId } from '@/lib/route';

const LIVE = ['accepted', 'active'];

export default function Report() {
  const id = useId();
  const event = useEvent(id);
  const me = useMe();
  const plan = useApi<Plan>(`/events/${id}/plan`);
  const crew = useApi<Crew>(`/events/${id}/crew`);
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const items = useApi<RunItem[]>(`/events/${id}/schedule`);
  const [kind, setKind] = useState('');
  const [target, setTarget] = useState('');
  const [minutes, setMinutes] = useState('20');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [dry, setDry] = useState(false);
  const { act, error, busy } = useAct();
  const router = useRouter();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const open = plan.data?.tasks.filter((t) => !['completed', 'waived', 'cancelled'].includes(t.status) && t.kind === 'task') ?? [];
  const nameOf = (t: number) => plan.data?.tasks.find((x) => x.id === t)?.title ?? '';

  const booked = kit.data?.bookings.filter((b) => b.status === 'confirmed').map((b) => b.resource).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i) ?? [];
  const lists: Record<string, [string, [string, string][]]> = {
    no_show: ['Who?', crew.data?.assignments.filter((a) => LIVE.includes(a.status)).map((a) => [String(a.id), `${a.name}, ${nameOf(a.task_id)}, ${time(a.starts_at)}`]) ?? []],
    equipment_down: ['What broke?', booked.filter((r) => r.kind === 'equipment').map((r) => [String(r.id), r.name])],
    venue_closed: ['Which room?', booked.filter((r) => r.kind === 'venue').map((r) => [String(r.id), r.name])],
    speaker_delay: ["Who's late?", items.data?.filter((i) => i.status === 'scheduled').map((i) => [String(i.id), `${i.title}, ${time(i.starts_at)}`]) ?? []],
    gate_overflow: ['Which job is swamped?', open.map((t) => [String(t.id), t.title])],
    other: ['Which job does it touch? (optional)', open.map((t) => [String(t.id), t.title])],
  };
  const [ask, options] = lists[kind] ?? ['', []];
  const hitTask = kind === 'no_show' ? crew.data?.assignments.find((a) => String(a.id) === target)?.task_id
    : ['equipment_down', 'venue_closed'].includes(kind) ? kit.data?.bookings.find((b) => String(b.resource.id) === target && b.task_id)?.task_id
    : kind === 'speaker_delay' ? items.data?.find((i) => String(i.id) === target)?.task_id : Number(target) || undefined;
  const chain = plan.data && hitTask ? waitsOn(plan.data, hitTask) : [];
  const label = options.find(([v]) => v === target)?.[1] ?? '';

  const send = () => act((key) => {
    const pick = Number(target) || null;
    return api.post(`/events/${id}/incidents`, {
      kind, title: kind === 'other' ? note.slice(0, 150) || 'Something is wrong' : kind === 'no_show' ? `${label.split(',')[0]} hasn't turned up` : kind === 'speaker_delay' ? `${label.split(',')[0]} is running ${minutes} min late` : `${KINDS[kind]}: ${label}`,
      description: note, severity: bad ? 'critical' : 'medium',
      ...(kind === 'no_show' ? { assignment_id: pick } : ['equipment_down', 'venue_closed'].includes(kind) ? { resource_id: pick } : kind === 'speaker_delay' ? { run_item_id: pick, delay_minutes: Number(minutes) } : { task_id: pick }),
    }, key);
  }, (r: { id: number; duplicate_of: number | null }) => router.push(`/events/${id}/incidents/${r.duplicate_of ?? r.id}`));

  const teams = plan.data ? [...new Set(open.map((t) => t.team).filter(Boolean))].slice(0, 5) as string[] : [];
  const ready = kind && (kind === 'other' ? note.trim().length > 2 : !!target);
  return (
    <Screen title={dry ? 'Break something' : "What's wrong?"} event={event.data} needs={[event, me, plan, crew, kit, items]}
      scene={teams.length > 1 ? <Bunting poles={teams.map((n) => { const hit = plan.data!.tasks.filter((t) => t.team === n); return { name: n, is: hit.some((t) => t.id === hitTask) ? 'bad' : hit.some((t) => chain.includes(t.id)) ? 'time' : 'ok' }; })} /> : undefined}>
      {dry ? <Practice id={id} /> : <Panel title="What happened?">
        <Picks>{Object.entries(KINDS).map(([k, t]) => <Pick key={k} on={kind === k} onClick={() => { setKind(k); setTarget(''); }}>{t}</Pick>)}</Picks>
        {kind && (options.length ? <Field label={ask} value={target} set={setTarget} options={[['', 'Pick one'], ...options]} /> : kind !== 'other' && <div style={{ marginTop: 14 }}><None>Nothing on this event fits that. Choose “Something else” and describe it.</None></div>)}
        {kind === 'speaker_delay' && <Field label="How late, in minutes?" type="number" min={5} max={240} value={minutes} set={setMinutes} />}
        {kind && <Field label={kind === 'other' ? "What's going on?" : 'Anything else? (optional)'} area value={note} set={setNote} maxLength={1000} />}
        {kind && <Switch on={bad} set={setBad} note="People could get hurt, or the event can't go on">This is serious</Switch>}
        <Oops>{error}</Oops>
        <Acts><Btn go aria-busy={busy} disabled={!ready} onClick={send}>{manage ? 'Find a fix' : 'Tell the organisers'}</Btn></Acts>
        <small style={{ marginTop: 12 }}>If someone is hurt, call campus security first. Cleo doesn't call for you.</small>
      </Panel>}
      <div className="stack">
        {!!hitTask && !dry && <Panel title="What this holds up">{chain.length ? <Rows>{chain.slice(0, 5).map((i) => { const t = plan.data!.tasks.find((x) => x.id === i)!; return <Row key={i} lead={<time>{time(t.starts_at)}</time>} title={t.title} detail={t.team} end={<Tag is="time">Waiting</Tag>} />; })}</Rows> : <None>Nothing else waits on this.</None>}</Panel>}
        {manage && me.data!.demo_mode && <Panel><Switch on={dry} set={setDry} note="Sets off a problem in the sample event so you can try the fixes">Just practising</Switch></Panel>}
        <Panel title="Already reported"><Incidents id={id} /></Panel>
      </div>
    </Screen>
  );
}

function Practice({ id }: { id: number }) {
  const list = useApi<{ key: string; label: string }[]>('/chaos/scenarios');
  const [pick, setPick] = useState('no_show');
  const { act, error, busy } = useAct();
  const reset = useAct();
  const router = useRouter();
  return (
    <Panel title="Chaos Lab">
      <p className="big">Pick something to go wrong. It runs through the same rules as a real problem, on sample data.</p>
      <Picks>{list.data?.map((s) => <Pick key={s.key} wide on={pick === s.key} onClick={() => setPick(s.key)}>{s.label}</Pick>)}</Picks>
      <Oops>{error}</Oops>
      <Acts><Btn go aria-busy={busy} onClick={() => act(() => api.post(`/events/${id}/chaos/${pick}`), (r: { id: number }) => router.push(`/events/${id}/incidents/${r.id}`))}>Set it off</Btn></Acts>
      <More label="Start the sample data again"><p>Puts every sample club, event and person back to the start. Accounts people made themselves are removed too, and everyone has to sign in again.</p><Oops>{reset.error}</Oops>
        <Acts><Btn aria-busy={reset.busy} onClick={() => reset.act(() => api.post('/demo/reset'), () => { location.href = '/signin'; })}>Reset the sample data</Btn></Acts></More>
    </Panel>
  );
}

type Line = { id: number; title: string; severity: string; status: string; is_simulation: boolean; created_at: string };
function Incidents({ id }: { id: number }) {
  const { data } = useApi<Line[]>(`/events/${id}/incidents`);
  if (!data) return <div className="sk" />;
  return data.length ? <><Good>{plural(data.filter((i) => ['resolved', 'rejected', 'withdrawn', 'duplicate'].includes(i.status)).length, 'problem')} sorted, {data.filter((i) => !['resolved', 'rejected', 'withdrawn', 'duplicate'].includes(i.status)).length} open.</Good><Btn href={`/events/${id}/incidents`} className="wide">See every problem</Btn></> : <None>Nothing has gone wrong yet.</None>;
}
