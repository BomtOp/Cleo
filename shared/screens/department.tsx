'use client';
import { plural, status, when } from '@cleo/shared';
import { useState } from 'react';
import { TaskForm } from '../parts/task-form';
import { Screen } from '@/components/screen';
import { Acts, Btn, Face, Field, Meter, NameLink, None, Nums, Oops, Panel, Row, Rows, Small, Stack, Tag, TextBtn, TextLink } from '@/components/ui';
import { openOut, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Dept = { id: number; name: string; can_manage: boolean; done: number; jobs: number;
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
      {d.can_manage && <Panel title="Add a job"><TaskForm id={id} team={d.id} plan={{ teams: [{ id: d.id, name: d.name }] }} at={event.data && +new Date(event.data.starts_at) > Date.now() ? event.data.starts_at : undefined} /></Panel>}
    </Stack></>}</Screen>;
}
