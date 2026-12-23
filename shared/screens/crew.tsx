'use client';
import { type Assignment, type Candidates, type Crew, type CrewSpot, first, type Plan, plural, status, type Task, time, timeFull } from '@cleo/shared';
import { useMemo, useState } from 'react';
import { CrewStage } from '@/components/crew-stage';
import { OpenJobs } from '../parts/guest-event';
import { Screen, Set } from '@/components/screen';
import { Acts, Big, Btn, Face, Field, H2, Links, More, None, Oops, Panel, Row, Rows, Sk, Slider, Small, Stack, Tag, TextBtn, Time, Why } from '@/components/ui';
import { api, share, toast, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId, useQuery } from '@/lib/route';
import type { TaskOpen } from '@cleo/shared';

const ms = (t: string) => +new Date(t);
const HERE = ['active', 'accepted'];

export default function CrewPage() {
  const id = useId();
  const event = useEvent(id);
  const crew = useApi<Crew>(`/events/${id}/crew`);
  const plan = useApi<Plan>(`/events/${id}/plan`);
  const jobs = useApi<TaskOpen[]>(`/events/${id}/open-jobs`);
  useLive(id);
  const wanted = Number(useQuery('job')) || null;
  const [job, setJob] = useState<number | null>(wanted);
  const [who, setWho] = useState<number | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const e = event.data;
  const from = e ? Math.floor(Math.min(ms(e.starts_at), ...(plan.data?.tasks ?? []).filter((t) => ms(t.starts_at) > ms(e.starts_at) - 12 * 36e5).map((t) => ms(t.starts_at))) / 9e5) * 9e5 : 0;
  const to = e ? ms(e.ends_at) : 1;
  const t = at ?? Math.min(to, Math.max(from, Math.floor(Date.now() / 9e5) * 9e5));
  const title = (taskId: number) => plan.data?.tasks.find((x) => x.id === taskId)?.title ?? '';

  const { spots, away } = useMemo(() => {
    const spots: CrewSpot[] = [];
    const away: string[] = [];
    const c = crew.data;
    if (!c) return { spots, away };
    const all = new Map(c.people.map((p) => [p.id, p.name]));
    c.assignments.forEach((a) => all.set(a.user_id, a.name));
    for (const [pid, name] of all) {
      const now = c.assignments.find((a) => a.user_id === pid && HERE.includes(a.status) && ms(a.starts_at) <= t && ms(a.ends_at) > t);
      if (now) spots.push({ id: pid, name, where: 'work', note: title(now.task_id) });
      else if (c.people.find((p) => p.id === pid)?.free.some((s) => ms(s.starts_at) <= t && ms(s.ends_at) > t)) spots.push({ id: pid, name, where: 'free' });
      else away.push(first(name));
    }
    return { spots, away };
  }, [crew.data, plan.data, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = spots.filter((s) => s.where === 'free');
  const need = (plan.data?.tasks ?? []).filter((x) => !['completed', 'waived', 'cancelled'].includes(x.status) && x.people_yes < x.people_needed && ms(x.ends_at) > Date.now());
  const picked = plan.data?.tasks.find((x) => x.id === job);
  const mine = crew.data?.assignments.filter((a) => a.user_id === who) ?? [];
  const person = who != null && (crew.data?.people.find((p) => p.id === who) ?? (mine[0] && { id: who, name: mine[0].name, max_hours: 0, free: [] }));

  return (
    <Screen height={330} title={free.length ? `${free.length} free at ${time(new Date(t))}` : manage ? `Nobody free at ${time(new Date(t))}` : 'The crew'} event={e} needs={[event, crew, plan]}
      scene={<CrewStage spots={spots} choose={setWho} chosen={who} />}>
      <Stack>
        <Panel title={`Who's where at ${time(new Date(t))}`}>
          <Slider label="Time" say={timeFull(new Date(t))} min={from} max={to} step={9e5} value={t} set={setAt} ends={[timeFull(new Date(from)), timeFull(new Date(to))]} />
          {!!away.length && <Small>Not free then: {away.slice(0, 8).join(', ')}{away.length > 8 && ` and ${away.length - 8} more`}</Small>}
        </Panel>
        {manage && !!crew.data?.swaps.length && <Swaps swaps={crew.data.swaps} />}
        {manage && <Staffing id={id} need={need} job={job} setJob={setJob} drafts={crew.data?.assignments.filter((a) => a.status === 'proposed') ?? []} title={title} />}
        {!!jobs.data?.length && <OpenJobs id={id} jobs={jobs.data} />}
      </Stack>
      <Stack side>
        {picked && manage ? <Find key={picked.id} id={id} task={picked} close={() => setJob(null)} asked={crew.data!.assignments.filter((a) => a.task_id === picked.id && a.status === 'offered')} />
          : person ? <Panel title={person.name}>
            <Big>{spots.find((s) => s.id === who)?.where === 'work' ? `On “${spots.find((s) => s.id === who)!.note}” at ${time(new Date(t))}.` : spots.some((s) => s.id === who) ? `Free at ${time(new Date(t))}.` : 'Not free then.'}</Big>
            {mine.length ? <Shifts id={id} list={mine} title={title} manage={manage} /> : <None>No jobs on this event yet.</None>}
            <Acts><Btn small onClick={() => setWho(null)}>Close</Btn>{manage && need[0] && spots.find((s) => s.id === who)?.where === 'free' && <Btn onClick={() => setJob(need[0].id)}>Find them a job</Btn>}</Acts></Panel>
          : <Panel title="Everyone on a job"><Shifts id={id} list={crew.data?.assignments.filter((a) => !['proposed', 'completed'].includes(a.status)) ?? []} title={title} manage={manage} names /></Panel>}
      </Stack>
    </Screen>
  );
}

function Shifts({ id, list, title, manage, names }: { id: number; list: Assignment[]; title: (t: number) => string; manage: boolean; names?: boolean }) {
  const { act, error } = useAct();
  if (!list.length) return <None>Nobody yet.</None>;
  return <><Rows>{list.map((a) => {
    const [s, w] = status('shift', a.status);
    return <Row key={a.id} lead={names ? <Face id={a.user_id} /> : <Time>{time(a.starts_at)}</Time>} title={names ? a.name : title(a.task_id)} detail={`${names ? `${title(a.task_id)}, ` : ''}${time(a.starts_at)} to ${timeFull(a.ends_at)}`} end={<Tag is={s}>{w}</Tag>}>
      {manage && ['offered', 'accepted'].includes(a.status) && <Links>
        {a.status === 'accepted' && <TextBtn onClick={() => act(() => api.post(`/events/${id}/assignments/${a.id}/check-in`), `${first(a.name)} is here`)}>They're here</TextBtn>}
        <TextBtn onClick={() => share(a.share_path!, 'Link copied. It works without signing in')}>Copy link</TextBtn><TextBtn onClick={() => act(() => api.del(`/events/${id}/assignments/${a.id}`), `${first(a.name)} is off the job`)}>Take off</TextBtn></Links>}
    </Row>;
  })}</Rows><Oops>{error}</Oops></>;
}

function Find({ id, task, close, asked }: { id: number; task: Task; close: () => void; asked: Assignment[] }) {
  const can = useApi<Candidates>(`/events/${id}/tasks/${task.id}/candidates`);
  const { act, error, busy } = useAct();
  const [over, setOver] = useState({ who: '', why: '' });
  const send = (user_id: number, name: string, why = '') => act((key) => api.post(`/events/${id}/tasks/${task.id}/offers`, { user_id, override_reason: why }, key), () => { toast(`${first(name)} has been asked`); setOver({ who: '', why: '' }); });
  const short = task.people_needed - task.people_yes;
  return (
    <Panel title={task.title}>
      <Big>{time(task.starts_at)} to {timeFull(task.ends_at)}. {short > 0 ? `Needs ${plural(short, 'more person', 'more people')}${task.skill ? ` who can do ${task.skill.toLowerCase()}` : ''}.` : 'Everyone is found.'}</Big>
      {!!asked.length && <Why items={asked.map((a) => ['time', `${a.name} hasn't answered yet`])} />}
      <Oops>{error}</Oops>
      {!can.data ? <Sk /> : can.data.can.length ? <Rows>{can.data.can.slice(0, 6).map((c, i) => <Row key={c.user_id} lead={<Face id={c.user_id} />} title={c.name} detail={c.reasons.join('. ')} end={short - asked.length > 0 && <Btn small go={!i} busy={busy} onClick={() => send(c.user_id, c.name)}>Ask</Btn>} />)}</Rows> : <None>Nobody who fits is free. You can move the job, or see why below.</None>}
      {!!can.data?.cannot.length && <More label={`Why not the other ${can.data.cannot.length}?`}><Rows>{can.data.cannot.map((c) => <Row key={c.user_id} title={c.name} detail={c.reason} />)}</Rows>
        <Field label="Ask someone anyway" value={over.who} set={(who) => setOver({ ...over, who })} options={[['', 'Pick a person'], ...can.data.cannot.map((c): [number, string] => [c.user_id, c.name])]} />
        <Field label="Why is it all right?" value={over.why} set={(why) => setOver({ ...over, why })} hint="Kept on the record. It can't double-book anyone." maxLength={300} />
        <Acts><Btn busy={busy} disabled={!over.who || over.why.trim().length < 3} onClick={() => send(Number(over.who), can.data!.cannot.find((c) => c.user_id === Number(over.who))!.name, over.why)}>Ask them</Btn></Acts></More>}
      <Acts><Btn small onClick={close}>Close</Btn></Acts>
    </Panel>
  );
}

type DraftOut = { method: string; people_considered: number; saved: boolean; picks: { task_id: number; task: string; user_id: number; name: string }[]; gaps: { task_id: number; task: string; missing: number }[] };
function Staffing({ id, need, job, setJob, drafts, title }: { id: number; need: Task[]; job: number | null; setJob: (id: number) => void; drafts: Assignment[]; title: (id: number) => string }) {
  const { act, error, busy } = useAct();
  const [out, setOut] = useState<DraftOut | null>(null);
  const [drop, setDrop] = useState('3');
  const [test, setTest] = useState<DraftOut | null>(null);
  return (
    <Panel title={need.length ? 'Still need people' : 'Every job has people'}>
      {need.length ? <Rows>{need.map((t) => <Row key={t.id} lead={<Time>{time(t.starts_at)}</Time>} title={t.title} detail={[t.skill, t.people_asked && `${t.people_asked} asked`].filter(Boolean).join(', ')} end={<TextBtn onClick={() => setJob(t.id)}>Find {t.people_needed - t.people_yes}</TextBtn>} />)}</Rows> : <None>Nice. Nobody left to find.</None>}
      {!!drafts.length && <><H2>Suggested</H2><Rows>{drafts.map((a) => <Row key={a.id} lead={<Face id={a.user_id} />} title={a.name} detail={`${title(a.task_id)}, ${time(a.starts_at)}`} end={<TextBtn onClick={() => act(() => api.del(`/events/${id}/assignments/${a.id}`), 'Taken out')}>Drop</TextBtn>} />)}</Rows></>}
      {out && !!out.gaps.length && <Why items={out.gaps.map((g) => ['bad', `${g.task} still misses ${g.missing}. Nobody suitable is free`])} />}
      <Oops>{error}</Oops>
      <Acts>{drafts.length ? <><Btn busy={busy} onClick={() => act(() => api.post<DraftOut>(`/events/${id}/staffing/draft?save=true`), (r: DraftOut) => setOut(r))}>Suggest again</Btn><Btn go={!job} busy={busy} onClick={() => act(() => api.post(`/events/${id}/staffing/send`), (r: { sent: number; skipped: { name: string; reason: string }[] }) => toast(`${r.sent} asked${r.skipped.length ? `, ${r.skipped.length} skipped because they got busy` : ''}`))}>Ask all {drafts.length}</Btn></>
        : !!need.length && <Btn go={!job} busy={busy} onClick={() => act(() => api.post<DraftOut>(`/events/${id}/staffing/draft?save=true`), (r: DraftOut) => setOut(r))}>Suggest a full crew</Btn>}</Acts>
      <Small>Suggestions weigh skills, free time and hours already worked. Nobody is asked until you say so.</Small>
      <More label="What if people drop out?"><Field label="How many?" type="number" min={1} max={50} value={drop} set={setDrop} />
        <Acts><Btn busy={busy} onClick={() => act(() => api.post<DraftOut>(`/events/${id}/staffing/draft?without=${Math.max(1, Number(drop) || 1)}`), (r: DraftOut) => setTest(r))}>Try it</Btn></Acts>
        {test && <Why items={test.gaps.length ? test.gaps.map((g) => ['bad', `${g.task} would miss ${g.missing}`]) : [['ok', `The open jobs can still be filled with ${test.people_considered} people left`]]} />}</More>
    </Panel>
  );
}

function Swaps({ swaps }: { swaps: Crew['swaps'] }) {
  const { act, error } = useAct();
  return <Panel title="Swaps"><Rows>{swaps.map((s) => <Row key={s.id} title={`${s.from} to ${s.to}`} detail={`${s.task}. ${s.reason}`} end={s.status === 'asked' ? <Tag is="time">Not answered</Tag> : null}>
    {s.status === 'agreed' && <Acts><Btn small onClick={() => act(() => api.post(`/swaps/${s.id}/decide`, { accept: false }), 'Swap turned down')}>No</Btn><Btn onClick={() => act(() => api.post(`/swaps/${s.id}/decide`, { accept: true }), 'Swapped')}>Allow the swap</Btn></Acts>}</Row>)}</Rows><Oops>{error}</Oops></Panel>;
}

