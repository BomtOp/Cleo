'use client';
import { cap, status, time, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { atLeast, ClubScreen } from '@/components/club-screen';
import { PeopleSearch } from '@/components/people-search';
import { Acts, Btn, Field, fromLocal, More, None, Oops, Panel, Row, Rows, Switch, Tag, toLocal, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Asset = { id: number; name: string; category: string; status: string; location: string; custody: { holder: string; due_at: string; overdue: boolean } | null };
type Assets = { assets: Asset[]; requests: { id: number; resource: string; event: string; starts_at: string; ends_at: string }[] };

export default function ClubKit() {
  const id = useId();
  const club = useClub(id);
  const read = useApi<Assets>(`/clubs/${id}/assets`);
  const { act, error, busy } = useAct();
  const lead = atLeast(club.data, 'lead');
  const list = read.data?.assets ?? [];
  const late = list.filter((a) => a.custody?.overdue).length;
  return (
    <ClubScreen club={club.data} title={late ? `${late} should be back by now` : 'What the club owns'} needs={[club, read]}>
      <Panel title="On the shelf">
        {list.length ? <Rows>{list.map((a) => { const [s, w] = status('other', a.status); return <Row key={a.id} title={a.name} detail={a.custody ? `With ${a.custody.holder}, due ${when(a.custody.due_at)}` : `${cap(a.category.replace(/_/g, ' '))}${a.location ? `, kept at ${a.location}` : ''}`}
          end={a.custody ? <Tag is={a.custody.overdue ? 'bad' : 'time'}>{a.custody.overdue ? 'Late' : 'Out'}</Tag> : <Tag is={s}>{w}</Tag>}>{lead && <Hand club={id} a={a} />}</Row>; })}</Rows> : <None>Nothing listed yet.</None>}
      </Panel>
      <div className="stack">
        {!!read.data?.requests.length && <Panel title="Other clubs are asking"><Rows>{read.data.requests.map((r) => <Row key={r.id} title={r.resource} detail={`${r.event}, ${time(r.starts_at)} to ${timeFull(r.ends_at)}`}>{lead && <Acts><Btn small aria-busy={busy} onClick={() => act(() => api.post(`/bookings/${r.id}/decide`, { approve: false }), 'Turned down')}>No</Btn><Btn go aria-busy={busy} onClick={() => act(() => api.post(`/bookings/${r.id}/decide`, { approve: true }), 'Lent. They have been told')}>Lend it</Btn></Acts>}</Row>)}</Rows><Oops>{error}</Oops></Panel>}
        {lead ? <Add id={id} first={!list.length} /> : <Panel><p className="big">A lead can add kit and hand it out.</p></Panel>}
      </div>
    </ClubScreen>
  );
}

function Hand({ club, a }: { club: number; a: Asset }) {
  const [due, setDue] = useState(toLocal(new Date(Date.now() + 3 * 864e5)));
  const [note, setNote] = useState('');
  const [works, setWorks] = useState(true);
  const { act, error, busy } = useAct();
  if (a.custody || a.status !== 'ok') return <More label={a.custody ? "It's back" : 'It works again'}>
    <Field label="Anything wrong with it?" value={note} set={setNote} maxLength={300} /><Switch on={works} set={setWorks}>It works</Switch><Oops>{error}</Oops>
    <Acts><Btn aria-busy={busy} onClick={() => act(() => api.post(`/clubs/${club}/assets/${a.id}/return`, { condition_note: note, works }), works ? `${a.name} is on the shelf` : `${a.name} is marked broken`)}>Save</Btn></Acts></More>;
  return <More label="Hand it to someone"><Field label="Back by" type="datetime-local" value={due} set={setDue} />
    <PeopleSearch label="Who's taking it?" action="Give it" pick={(p) => act(() => api.post(`/clubs/${club}/assets/${a.id}/take`, { holder_id: p.id, due_at: fromLocal(due) }), `${p.name} has ${a.name}`)} /><Oops>{error}</Oops>
    <TextBtn onClick={() => act(() => api.post(`/clubs/${club}/assets/${a.id}/return`, { works: false }), `${a.name} is marked broken`)}>It's broken</TextBtn></More>;
}

function Add({ id, first }: { id: number; first: boolean }) {
  const [f, setF] = useState({ name: '', category: 'projector', location: '' });
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${id}/assets`, f, key), `${f.name} is listed`).then((r) => r && setF({ ...f, name: '' })); }}>
    <h2>Add something</h2><Field label="What is it?" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} />
    <Field label="Kind" value={f.category} set={(category) => setF({ ...f, category })} options={[['projector', 'Projector'], ['sound_system', 'Sound system'], ['microphone', 'Microphone'], ['camera_kit', 'Camera kit'], ['laptop', 'Laptop'], ['lights', 'Lights'], ['furniture', 'Furniture'], ['other', 'Something else']]} hint="Cleo swaps like for like when something breaks." />
    <Field label="Where is it kept?" value={f.location} set={(location) => setF({ ...f, location })} maxLength={80} /><Oops>{error}</Oops><Acts><button className={`btn ${first ? 'go' : ''}`} aria-busy={busy}>Add it</button></Acts></form>;
}
