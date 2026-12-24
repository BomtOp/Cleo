'use client';
import { plural } from '@cleo/shared';
import { useState } from 'react';
import { Chart, type Post } from '../parts/chart';
import { PeopleSearch } from '../parts/people-search';
import { Screen } from '@/components/screen';
import { Acts, Btn, Face, Field, Meter, NameLink, None, Oops, Panel, Pick, Picks, Row, Rows, Small, Stack, TextBtn, TextLink } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

export type Team = { id: number; name: string; done: number; jobs: number; crew: number; mine: boolean };
type All = { can_manage: boolean; is_lead: boolean; posts: (Post & { level: string; team_id: number | null })[]; teams: Team[] };
export const LEVELS: [string, string][] = [['patron', 'Event patron'], ['faculty', 'Faculty coordinator'], ['head', 'Event head'], ['co_head', 'Co-head'], ['secretary', 'Organising secretary'], ['dept_head', 'Department head'], ['joint_head', 'Joint head'], ['team_lead', 'Team lead'], ['member', 'Committee member'], ['volunteer', 'Volunteer']];
const TOP = ['head', 'co_head', 'secretary'];
const DEPARTMENTS = ['Technical', 'Hospitality', 'Public Relations', 'Marketing', 'Media and Photography', 'Videography', 'Designing', 'Registration', 'Logistics', 'Finance', 'Sponsorship', 'Security', 'Stage Management', 'Anchoring', 'Transportation', 'Food and Accommodation'];

export default function Committee() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<All>(`/events/${id}/committee`);
  const [q, setQ] = useState('');
  const [list, setList] = useState(false);
  const [edit, setEdit] = useState<(Post & { level: string; team_id: number | null }) | null>(null);
  const d = read.data;
  const over = ['closed', 'cancelled'].includes(event.data?.status ?? '');
  const mine = d?.teams.filter((t) => t.mine) ?? [];
  const found = d?.posts.filter((p) => `${p.name} ${p.title} ${p.department}`.toLowerCase().includes(q.toLowerCase())) ?? [];
  const team = (p: Post) => d?.teams.find((t) => t.id === p.team_id)?.name;
  return <Screen title={d ? `${plural(new Set(d.posts.map((p) => p.user_id)).size, 'person', 'people')}, ${plural(d.teams.length, 'department')}` : 'Committee'} event={event.data} needs={[event, read]} wide>{d && <>
    <Stack>
      <Panel title="Who answers to whom"><Field label="Find someone" value={q} set={setQ} placeholder="Name, place or branch" /><Picks><Pick on={!list} onClick={() => setList(false)}>Chart</Pick><Pick on={list} onClick={() => setList(true)}>List</Pick></Picks></Panel>
      {list || q ? <Panel>{found.length ? <Rows>{found.map((p) => <Row key={p.id} lead={<Face id={p.user_id} photo={p.photo} />} title={<NameLink href={`/people/${p.user_id}`}>{p.name}</NameLink>} detail={[p.title, team(p), p.department].filter(Boolean).join(', ')} end={p.can_edit && !over ? <TextBtn onClick={() => setEdit(p)}>Change</TextBtn> : null} />)}</Rows> : <None>Nobody like that.</None>}</Panel>
        : <Chart posts={d.posts} extra={(p) => p.can_edit && !over ? <TextBtn onClick={() => setEdit(p as typeof edit)}>Change</TextBtn> : null} />}
    </Stack>
    <Stack>
      {!over && (d.can_manage || !!mine.length) && <Place key={edit?.id ?? 0} id={id} d={d} post={edit} close={() => setEdit(null)} />}
      <Panel title="Departments">{d.teams.length ? <Rows>{d.teams.map((t) => <Row key={t.id} title={<TextLink href={`/events/${id}/committee/${t.id}`}>{t.name}</TextLink>} detail={`${plural(t.crew, 'person', 'people')} on shifts, ${t.done} of ${plural(t.jobs, 'job')} done`}><Meter part={t.done} of={t.jobs} label={`${t.name}: ${t.done} of ${t.jobs} jobs done`} /></Row>)}</Rows> : <None>No departments yet.</None>}{d.can_manage && !over && <NewTeam id={id} have={d.teams.map((t) => t.name)} />}</Panel>
    </Stack></>}</Screen>;
}

function NewTeam({ id, have }: { id: number; have: string[] }) {
  const left = DEPARTMENTS.filter((x) => !have.some((h) => h.toLowerCase() === x.toLowerCase()));
  const [f, setF] = useState({ pick: left[0] ?? '', own: '' });
  const { act, error, busy } = useAct();
  const name = f.pick || f.own.trim();
  return <><Field label="Add a department" value={f.pick} set={(pick) => setF({ ...f, pick })} options={[...left.map((x): [string, string] => [x, x]), ['', 'Something else']]} />{!f.pick && <Field label="Its name" value={f.own} set={(own) => setF({ ...f, own })} maxLength={60} />}<Oops>{error}</Oops><Acts><Btn small busy={busy} disabled={name.length < 2} onClick={() => act(() => api.post(`/events/${id}/teams`, { name }), `${name} added`).then((r) => r && setF({ pick: left.find((x) => x !== name) ?? '', own: '' }))}>Add it</Btn></Acts></>;
}

function Place({ id, d, post, close }: { id: number; d: All; post: All['posts'][number] | null; close: () => void }) {
  const mine = d.teams.filter((t) => t.mine);
  const [f, setF] = useState({ level: post?.level ?? (d.can_manage ? 'dept_head' : 'member'), team: String(post?.team_id ?? mine[0]?.id ?? ''), title: post?.title ?? '', does: post?.responsibilities ?? '', boss: String((post && d.posts.some((p) => p.id === post.reports_to) && post.reports_to! > 0 ? post.reports_to : '') ?? '') });
  const [who, setWho] = useState<{ id: number; name: string } | null>(post ? { id: post.user_id, name: post.name } : null);
  const { act, error, busy } = useAct();
  const levels = LEVELS.filter(([l]) => (TOP.includes(l) ? d.is_lead : d.can_manage || ['team_lead', 'member', 'volunteer'].includes(l)));
  const whole = ['patron', 'faculty', ...TOP].includes(f.level);
  const send = () => { const body = { level: f.level, user_id: who!.id, team_id: whole ? null : Number(f.team) || null, title: f.title, responsibilities: f.does, reports_to_id: Number(f.boss) || null };
    act((key) => (post ? api.put(`/committee/${post.id}`, body) : api.post(`/events/${id}/committee`, body, key)), post ? 'Changed' : `${who!.name} has been told`).then((r) => { if (r) { close(); setWho(null); setF({ ...f, title: '', does: '', boss: '' }); } }); };
  return <Panel title={post ? `Change ${post.name}'s place` : 'Give someone a place'}>
    {who ? <Rows><Row lead={<Face id={who.id} />} title={who.name} end={<TextBtn onClick={() => setWho(null)}>Someone else</TextBtn>} /></Rows> : <PeopleSearch label="Who?" action="Choose" pick={setWho} />}
    <Field label="Place" value={f.level} set={(level) => setF({ ...f, level, title: '' })} options={levels} />
    {!whole && <Field label="Department" value={f.team} set={(team) => setF({ ...f, team, title: '' })} options={[...(d.can_manage && !['dept_head', 'joint_head'].includes(f.level) ? [['', 'Whole event'] as [string, string]] : []), ...(d.can_manage ? d.teams : mine).map((t): [number, string] => [t.id, t.name])]} />}
    <Field label="Title (optional)" value={f.title} set={(title) => setF({ ...f, title })} maxLength={60} placeholder="Cleo fills this in" /><Field label="What they do (optional)" area value={f.does} set={(does) => setF({ ...f, does })} maxLength={500} />
    <Field label="Answers to" value={f.boss} set={(boss) => setF({ ...f, boss })} options={[['', 'Whoever is above them'], ...d.posts.filter((p) => p.id > 0 && p.id !== post?.id).map((p): [number, string] => [p.id, `${p.name}, ${p.title}`])]} />
    {TOP.includes(f.level) && <Small>This lets them change everything about the event.</Small>}
    <Oops>{error}</Oops><Acts>{post && <Btn small onClick={close}>Cancel</Btn>}<Btn go busy={busy} disabled={!who} onClick={send}>{post ? 'Save' : 'Give them the place'}</Btn></Acts>
    {post && <Acts><Btn busy={busy} onClick={() => act(() => api.del(`/committee/${post.id}`), `${post.name} is off the chart`).then((r) => r && close())}>Take them off the chart</Btn></Acts>}</Panel>;
}
