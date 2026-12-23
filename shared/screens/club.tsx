'use client';
import { away, cap, type Club, date, plural, status } from '@cleo/shared';
import { useState } from 'react';
import { atLeast, ClubScreen } from '../parts/club-screen';
import { HandlesForm } from '../parts/handles';
import { PeopleSearch } from '../parts/people-search';
import { Elsewhere } from '../parts/share';
import { Crowd } from '@/components/screen';
import { Acts, Big, Br, Btn, Face, Field, Form, Good, H2, More, NameLink, None, Oops, P, Panel, Row, Rows, Sk, Small, Stack, Submit, Switch, Tag, TextBtn, TextLink } from '@/components/ui';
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
  const event = (e: Club['events'][number]) => { const [s, w] = status('event', e.status); return <Row key={e.id} title={<NameLink href={`/events/${e.id}`}>{e.name}</NameLink>} detail={date(e.starts_at)} end={c?.my_role || e.status === 'live' ? <Tag is={s}>{w}</Tag> : null} />; };
  return (
    <ClubScreen club={c} title={c?.name ?? ''} needs={[read, me]} scene={c?.runs_it.length ? <Crowd people={(c.members ?? c.runs_it).map((m) => ({ id: m.user_id, name: m.name, note: cap(m.role) }))} /> : undefined}>
      {c && <>
        <Stack>
          <Panel><Big>{c.tagline || 'No tagline yet.'}</Big>{!!c.about && <P>{c.about}</P>}<Elsewhere handles={c.handles} />
            <Rows>{!!c.meets && <Row title="Meets" detail={c.meets} />}<Row title={plural(c.member_count, 'member')} detail={c.runs_it.length ? `Run by ${c.runs_it.map((r) => r.name).join(' and ')}` : 'Nobody runs it right now'} /></Rows>
            {!c.my_role && c.drives.map((d) => <Apply key={d.id} club={c.id} drive={d} />)}
            {!c.my_role && !c.drives.length && <None>They aren't taking new people right now.</None>}
            {lead && <Acts><Btn go href={`/events/new?club=${c.id}`}>Plan an event</Btn></Acts>}
            {!c.my_role && <More label="Ask them something"><Ask club={c.id} /></More>}
            {lead && <More label="Change what the campus sees"><ClubFace key={c.id} club={c} /></More>}
            {lead && <More label="Your social pages"><HandlesForm start={c.handles} save={(handles) => api.patch(`/clubs/${c.id}`, { handles })} note="They show on your page, and get tagged when people share your events." /></More>}</Panel>
          <Panel title="Events">{upcoming.length ? <Rows>{upcoming.map(event)}</Rows> : <None>Nothing coming up.</None>}{!!past.length && <More label={`${past.length} earlier`}><Rows>{past.map(event)}</Rows></More>}</Panel>
          <Panel title="News">
            {c.announcements.length ? <Rows>{c.announcements.map((a) => <Row key={a.id} title={a.title} detail={<>{a.body}<Br />{a.author}, {away(a.created_at)}{c.my_role && !a.is_public && '. Members only'}</>} end={a.is_public && <TextLink href={`/n/${a.id}`}>Share</TextLink>} />)}</Rows> : <None>No news yet.</None>}
            {lead && <More label="Tell everyone something"><Announce id={id} events={upcoming.filter((e) => ['approved', 'live'].includes(e.status))} /></More>}</Panel>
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
function Ask({ club }: { club: number }) {
  const [question, setQuestion] = useState('');
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/clubs/${club}/ask`, { question }), 'Sent to the people who run it').then((r) => r && setQuestion('')); }}>
    <Field label="Your question" area value={question} set={setQuestion} required minLength={3} maxLength={500} />
    <Small>They'll see your name and email, so they can reply.</Small><Oops>{error}</Oops><Acts><Submit busy={busy}>Ask</Submit></Acts></Form>;
}
function ClubFace({ club }: { club: Club }) {
  const [f, setF] = useState({ tagline: club.tagline, about: club.about, meets: club.meets });
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.patch(`/clubs/${club.id}`, f), 'Saved'); }}>
    <Field label="In one line" value={f.tagline} set={(tagline) => setF({ ...f, tagline })} maxLength={140} />
    <Field label="What you do" area value={f.about} set={(about) => setF({ ...f, about })} maxLength={1000} />
    <Field label="When and where you meet" value={f.meets} set={(meets) => setF({ ...f, meets })} maxLength={140} />
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Save</Submit></Acts></Form>;
}
function Announce({ id, events }: { id: number; events: Club['events'] }) {
  const start = { title: '', body: '', needs_ack: false, is_public: false, event_id: '' };
  const [f, setF] = useState(start);
  const { act, error, busy } = useAct();
  return <Form submit={() => { act((key) => api.post(`/clubs/${id}/announcements`, { ...f, event_id: Number(f.event_id) || null }, key), 'Everyone in the club has been told').then((r) => r && setF(start)); }}>
    <Field label="Headline" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={120} /><Field label="Details" area value={f.body} set={(body) => setF({ ...f, body })} maxLength={2000} />
    {!!events.length && <Field label="Is it about an event?" value={f.event_id} set={(event_id) => setF({ ...f, event_id })} options={[['', 'No'], ...events.map((e): [number, string] => [e.id, e.name])]} hint="Then anyone who shares it brings people to that event." />}
    <Switch on={f.is_public} set={(is_public) => setF({ ...f, is_public })} note="It shows on the campus home, and anyone can share it">Tell the whole campus</Switch>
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
