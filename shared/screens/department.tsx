'use client';
import { plural, rupees, status, when } from '@cleo/shared';
import { useState } from 'react';
import { TaskForm } from '../parts/task-form';
import { Screen } from '@/components/screen';
import { Acts, Btn, Face, Field, Meter, NameLink, None, Nums, Oops, Panel, Row, Rows, Small, Stack, Tag, TextBtn, TextLink } from '@/components/ui';
import { api, openOut, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Dept = { looks_after: string; can_give: boolean; budget: { planned: number; spent: number } | null; id: number; name: string; can_manage: boolean; done: number; jobs: number;
  people: { user_id: number; name: string; photo: string; title: string; responsibilities: string; now: string; hours: number; phone: string }[];
  tasks: { id: number; title: string; status: string; starts_at: string; ends_at: string; late: boolean; people_needed: number; who: string[] }[];
  kit: { id: number; name: string; status: string; starts_at: string; ends_at: string }[]; waiting: { title: string; detail: string; link: string }[] };

/** One department's own dashboard: its people, its jobs, its kit and what it's waiting for. */
export default function Department() {
  const [id, team] = [useId(), useId('team')];
  const event = useEvent(id);
  const read = useApi<Dept>(`/events/${id}/departments/${team}`, 20000);
  useLive(id);
  const [show, setShow] = useState('');
  const d = read.data;
  const left = d?.tasks.filter((t) => !['completed', 'waived'].includes(t.status)) ?? [];
  const tasks = d?.tasks.filter((t) => !show || (show === 'left' ? left.includes(t) : show === 'late' ? t.late : t.who.length < t.people_needed)) ?? [];
  return <Screen title={d?.name ?? 'Department'} event={event.data} needs={[event, read]} scene={null} wide>{d && <>
    <Stack>
      <Panel title={`${d.done} of ${plural(d.jobs, 'job')} done`}><Meter part={d.done} of={d.jobs} label={`${d.done} of ${d.jobs} jobs done`} /><Nums items={[[left.length, 'to do'], [d.tasks.filter((t) => t.late).length, 'late'], [d.people.filter((p) => p.now === 'free').length, 'free right now']]} /></Panel>
      <Panel title="Jobs and duties"><Field label="Show" value={show} set={setShow} options={[['', 'All'], ['left', 'Still to do'], ['late', 'Late'], ['thin', 'Need more people']]} />
        {tasks.length ? <Rows>{tasks.map((t) => { const [is, word] = status('task', t.status); return <Row key={t.id} later={['completed', 'waived'].includes(t.status)} title={t.title} detail={`${when(t.starts_at)}. ${t.who.length ? t.who.join(', ') : 'Nobody yet'}`} end={<Tag is={t.late ? 'bad' : is}>{t.late ? 'Late' : word}</Tag>} />; })}</Rows> : <None>Nothing here.</None>}
        <Acts><Btn small href={`/events/${id}/plan`}>All tasks</Btn><Btn small href={`/events/${id}/crew`}>Fill shifts</Btn></Acts></Panel>
    </Stack>
    <Stack>
      {!!d.waiting.length && <Panel title="Waiting on an answer"><Rows>{d.waiting.map((w, i) => <Row key={i} title={<TextLink href={w.link}>{w.title}</TextLink>} detail={w.detail} />)}</Rows></Panel>}
      <Panel title="People">{d.people.length ? <Rows>{d.people.map((p) => <Row key={p.user_id} lead={<Face id={p.user_id} photo={p.photo} />} title={<NameLink href={`/people/${p.user_id}`}>{p.name}</NameLink>} detail={`${p.title}. ${plural(p.hours, 'hour')} of duty`} end={<Tag is={p.now === 'free' ? 'ok' : 'time'}>{p.now === 'free' ? 'Free' : p.now === 'away' ? 'Away' : 'On a shift'}</Tag>}>{!!p.responsibilities && <Small>{p.responsibilities}</Small>}{!!p.phone && <TextBtn onClick={() => openOut(`tel:${p.phone.replace(/\s/g, '')}`)}>Call {p.phone}</TextBtn>}</Row>)}</Rows> : <None>Nobody yet.</None>}</Panel>
      <Panel title="Rooms and kit">{d.kit.length ? <Rows>{d.kit.map((k) => { const [is, word] = status('other', k.status); return <Row key={k.id} title={k.name} detail={when(k.starts_at)} end={<Tag is={k.status === 'rejected' ? 'bad' : is}>{word}</Tag>} />; })}</Rows> : <None>Nothing booked for this department's jobs.</None>}<TextLink href={`/events/${id}/resources`}>Ask for something</TextLink></Panel>
      <Panel title="Dates"><TextLink href={`/events/${id}/calendar?team=${d.id}`}>{`${d.name}'s calendar`}</TextLink></Panel>
      {!!d.budget && <Panel title="Money"><Meter part={d.budget.spent} of={d.budget.planned} label={`${rupees(d.budget.spent)} of ${rupees(d.budget.planned)} spent`} /><Small>{`${rupees(d.budget.spent)} spent of ${rupees(d.budget.planned)}`}</Small><TextLink href={`/events/${id}/expenses`}>Bills</TextLink></Panel>}
      {(d.can_give || !!d.looks_after) && <Area id={id} d={d} />}
      {d.can_manage && <Panel title="Add a job"><TaskForm id={id} team={d.id} plan={{ teams: [{ id: d.id, name: d.name }] }} at={event.data && +new Date(event.data.starts_at) > Date.now() ? event.data.starts_at : undefined} /></Panel>}
    </Stack></>}</Screen>;
}

const AREAS: Record<string, [string, string]> = { photos: ['Photos and videos', 'album'], guests: ['Guests and hospitality', 'hospitality'], sponsors: ['Sponsors', 'sponsors'], money: ['Money and bills', 'expenses'], kit: ['Rooms and kit', 'resources'] };
/** Handing a whole part of the event to a department, so its people can run it without being organisers. */
function Area({ id, d }: { id: number; d: Dept }) {
  const { act, error } = useAct();
  const now = AREAS[d.looks_after];
  return <Panel title="In charge of">{d.can_give ? <Field label="This department looks after" value={d.looks_after} set={(area) => act(() => api.put(`/events/${id}/departments/${d.id}/area`, { area }), 'Saved')} options={[['', 'Nothing special'], ...Object.entries(AREAS).map(([k, [n]]): [string, string] => [k, n])]} hint="Its head can then run that part of the event." /> : <Small>{`${d.name} looks after ${now?.[0].toLowerCase()}.`}</Small>}
    <Oops>{error}</Oops>{now && <TextLink href={`/events/${id}/${now[1]}`}>{`Open ${now[0].toLowerCase()}`}</TextLink>}</Panel>;
}
