'use client';
import { away, cap, type Club, date, plural, status } from '@cleo/shared';
import { useState } from 'react';
import { atLeast, ClubScreen } from '../parts/club-screen';
import { PeopleSearch } from '../parts/people-search';
import { Crowd } from '@/components/screen';
import { Acts, Big, Br, Btn, Face, Field, Form, Good, H2, More, NameLink, None, Oops, P, Panel, Row, Rows, Sk, Small, Stack, Submit, Switch, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useClub, useMe } from '@/lib/data';
import { useId } from '@/lib/route';

export default function ClubPage() {
  const id = useId();
  const read = useClub(id);
  const me = useMe();
  const { act, error } = useAct();
  const c = read.data;
  const lead = atLeast(c, 'lead');
  const president = atLeast(c, 'president');
  const mine = c?.members?.find((m) => m.user_id === me.data?.id);
  const upcoming = c?.events.filter((e) => !['closed', 'cancelled'].includes(e.status)) ?? [];
  const past = c?.events.filter((e) => ['closed', 'cancelled'].includes(e.status)) ?? [];
  const event = (e: Club['events'][number]) => { const [s, w] = status('event', e.status); return <Row key={e.id} title={<NameLink href={`/events/${e.id}`}>{e.name}</NameLink>} detail={date(e.starts_at)} end={<Tag is={s}>{w}</Tag>} />; };
  return (
    <ClubScreen club={c} title={c?.name ?? ''} needs={[read, me]} scene={c?.members?.length ? <Crowd people={c.members.map((m) => ({ id: m.user_id, name: m.name, note: cap(m.role) }))} /> : undefined}>
      {c && <>
        <Stack>
          <Panel><Big>{c.tagline || 'No tagline yet.'}</Big>
            {!c.my_role && c.drives.map((d) => <Apply key={d.id} club={c.id} drive={d} />)}
            {!c.my_role && !c.drives.length && <None>They aren't taking new people right now.</None>}
            {lead && <Acts><Btn go href={`/events/new?club=${c.id}`}>Plan an event</Btn></Acts>}</Panel>
          <Panel title="Events">{upcoming.length ? <Rows>{upcoming.map(event)}</Rows> : <None>Nothing coming up.</None>}{!!past.length && <More label={`${past.length} earlier`}><Rows>{past.map(event)}</Rows></More>}</Panel>
          {c.announcements && <Panel title="News">
            {c.announcements.length ? <Rows>{c.announcements.map((a) => <Row key={a.id} title={a.title} detail={<>{a.body}<Br />{a.author}, {away(a.created_at)}</>} />)}</Rows> : <None>No news yet.</None>}
            {lead && <More label="Tell everyone something"><Announce id={id} /></More>}</Panel>}
        </Stack>
        {c.members && <Stack>
          <Panel title={plural(c.members.length, 'member')}>
            <Rows>{c.members.map((m) => <Row key={m.id} lead={<Face id={m.user_id} />} title={m.name} detail={cap(m.role)}>
              {(lead || mine?.id === m.id) && <More label={mine?.id === m.id ? 'You' : 'Manage'}>
                {lead && <Skills club={id} member={m.id} />}
                {president && <Field label="Role" value={m.role} set={(role) => act(() => api.patch(`/clubs/${id}/members/${m.id}`, { role }), `${m.name} is now ${role}`)} options={[['member', 'Member'], ['lead', 'Lead'], ['president', 'President']]} />}
                {(president || mine?.id === m.id) && <Acts><Btn small onClick={() => act(() => api.patch(`/clubs/${id}/members/${m.id}`, { leave: true }), mine?.id === m.id ? "You've left" : `${m.name} is out`)}>{mine?.id === m.id ? 'Leave the club' : 'Remove'}</Btn></Acts>}
              </More>}</Row>)}</Rows>
            <Oops>{error}</Oops>
            {lead && <More label="Add someone"><PeopleSearch label="Who?" action="Add" pick={(p) => act(() => api.post(`/clubs/${id}/members`, { user_id: p.id }), `${p.name} is in`)} /></More>}
          </Panel>
          <Panel title={c.committee ? `Committee ${c.committee.label}` : 'Committee'}>
            {c.committee?.roles.length ? <Rows>{c.committee.roles.map((r) => <Row key={r.id} title={r.title} detail={`${r.name}${r.responsibilities ? `. ${r.responsibilities}` : ''}`} />)}</Rows> : <None>No roles written down yet.</None>}
            {president && c.committee && <More label="Add a role"><CommitteeRole club={c} /></More>}</Panel>
        </Stack>}
      </>}
    </ClubScreen>
  );
}

function Apply({ club, drive }: { club: number; drive: Club['drives'][number] }) {
  const [answers, setAnswers] = useState(drive.questions.map(() => ''));
  const [sent, setSent] = useState(false);
  const { act, error, busy } = useAct();
  if (sent) return <Good>Sent. They'll message you with an answer.</Good>;
  return <Form submit={() => { act((key) => api.post(`/clubs/${club}/drives/${drive.id}/apply`, { answers }, key), () => setSent(true)); }}>
    <H2>{drive.title}</H2><P>{drive.description}</P><Small>Closes {date(drive.closes_at)}</Small>
    {drive.questions.map((q, i) => <Field key={i} label={q} area value={answers[i]} set={(v) => setAnswers(answers.map((a, k) => (k === i ? v : a)))} required maxLength={1000} />)}
    <Oops>{error}</Oops><Acts><Submit go busy={busy}>Apply</Submit></Acts></Form>;
}
function Announce({ id }: { id: number }) {
  const [f, setF] = useState({ title: '', body: '', needs_ack: false });
  const { act, error, busy } = useAct();
  return <Form submit={() => { act((key) => api.post(`/clubs/${id}/announcements`, f, key), 'Everyone in the club has been told').then((r) => r && setF({ title: '', body: '', needs_ack: false })); }}>
    <Field label="Headline" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={120} /><Field label="Details" area value={f.body} set={(body) => setF({ ...f, body })} maxLength={2000} />
    <Switch on={f.needs_ack} set={(needs_ack) => setF({ ...f, needs_ack })}>Ask them to say they've read it</Switch>
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Tell the club</Submit></Acts></Form>;
}
type Profile = { user_id: number; max_hours: number; skills: { id: number; name: string; verified: boolean; needs_verification: boolean }[] };
function Skills({ club, member }: { club: number; member: number }) {
  const { data } = useApi<Profile>(`/clubs/${club}/members/${member}/profile`);
  const { act, error } = useAct();
  if (!data) return <Sk />;
  return <>{data.skills.length ? <Rows>{data.skills.map((s) => <Row key={s.id} title={s.name} end={s.verified ? <Tag is="ok">Checked</Tag> : s.needs_verification ? <TextBtn onClick={() => act(() => api.post(`/users/${data.user_id}/skills/${s.id}/verify`), `${s.name} is checked`)}>I've checked this</TextBtn> : <Tag is="time">Self-taught</Tag>} />)}</Rows> : <None>No skills listed.</None>}<Small>Will do up to {data.max_hours} hours a day.</Small><Oops>{error}</Oops></>;
}
function CommitteeRole({ club }: { club: Club }) {
  const [f, setF] = useState({ title: '', responsibilities: '', user_id: '' });
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/clubs/${club.id}/committee`, { ...f, user_id: Number(f.user_id) }), 'Added').then((r) => r && setF({ title: '', responsibilities: '', user_id: '' })); }}>
    <Field label="Title" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={60} placeholder="Treasurer" />
    <Field label="Who?" value={f.user_id} set={(user_id) => setF({ ...f, user_id })} required options={[['', 'Pick a member'], ...club.members!.map((m): [number, string] => [m.user_id, m.name])]} />
    <Field label="What they look after" area value={f.responsibilities} set={(responsibilities) => setF({ ...f, responsibilities })} maxLength={500} />
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Add the role</Submit></Acts></Form>;
}
