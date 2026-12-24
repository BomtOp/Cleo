'use client';
import { cap, KIT, status, time, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { atLeast } from '../parts/club-role';
import { num } from '../parts/num';
import { CHECKS } from '../parts/checks';
import { PeopleSearch } from '../parts/people-search';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, fromLocal, H2, More, NameLink, None, Oops, Pair, Panel, Row, Rows, Stack, Submit, Switch, Tag, TextBtn, toLocal } from '@/components/ui';
import { api, download, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Asset = { id: number; name: string; category: string; status: string; location: string; tag: string; condition: string; check_due: boolean; custody: { holder: string; due_at: string; overdue: boolean } | null };
type Assets = { assets: Asset[]; requests: { id: number; resource: string; event: string; starts_at: string; ends_at: string }[] };

export default function ClubKit() {
  const id = useId();
  const club = useClub(id);
  const read = useApi<Assets>(`/clubs/${id}/assets`);
  const { act, error, busy } = useAct();
  const lead = atLeast(club.data, 'lead');
  const [find, setFind] = useState('');
  const [show, setShow] = useState('');
  const list = read.data?.assets ?? [];
  const shown = list.filter((a) => `${a.name} ${a.tag} ${a.location} ${a.custody?.holder ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())
    && (!show || (show === 'out' ? !!a.custody : show === 'late' ? !!a.custody?.overdue : show === 'broken' ? a.status !== 'ok' : show === 'check' ? a.check_due : !a.custody && a.status === 'ok')));
  const late = list.filter((a) => a.custody?.overdue).length;
  return (
    <Screen club={club.data} title={late ? `${late} should be back by now` : 'What the club owns'} needs={[club, read]}>
      <Panel title="On the shelf">
        {list.length > 3 && <Pair><Field label="Find" value={find} set={setFind} placeholder="Name, number or person" /><Field label="Show" value={show} set={setShow} options={[['', 'All of it'], ['in', 'On the shelf'], ['out', 'Out'], ['late', 'Late'], ['broken', 'Not working'], ['check', 'Check due']]} /></Pair>}
        {shown.length ? <Rows>{shown.map((a) => { const [s, w] = status('other', a.status === 'ok' ? 'ok' : ['damaged', 'missing', 'repair'].includes(a.condition) ? a.condition : a.status); return <Row key={a.id} title={<NameLink href={`/kit/${a.id}`}>{a.name}</NameLink>} detail={a.custody ? `With ${a.custody.holder}, due ${when(a.custody.due_at)}` : `${a.tag}. ${cap(a.category.replace(/_/g, ' '))}${a.location ? `, kept at ${a.location}` : ''}${a.check_due ? '. Check due' : ''}`}
          end={a.custody ? <Tag is={a.custody.overdue ? 'bad' : 'time'}>{a.custody.overdue ? 'Late' : 'Out'}</Tag> : <Tag is={s}>{w}</Tag>}>{lead && <Hand club={id} a={a} />}</Row>; })}</Rows> : <None>{list.length ? 'None like that.' : 'Nothing listed yet.'}</None>}
        {lead && !!list.length && <Acts><Btn small busy={busy} onClick={() => act(() => download('kit-tags', id))}>Print stickers</Btn><Btn small busy={busy} onClick={() => act(() => download('kit-list', id))}>Print the register</Btn></Acts>}
      </Panel>
      <Stack>
        {!!read.data?.requests.length && <Panel title="Other clubs are asking"><Rows>{read.data.requests.map((r) => <Row key={r.id} title={r.resource} detail={`${r.event}, ${time(r.starts_at)} to ${timeFull(r.ends_at)}`}>{lead && <Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/bookings/${r.id}/decide`, { approve: false }), 'Turned down')}>No</Btn><Btn go busy={busy} onClick={() => act(() => api.post(`/bookings/${r.id}/decide`, { approve: true }), 'Lent. They have been told')}>Lend it</Btn></Acts>}</Row>)}</Rows><Oops>{error}</Oops></Panel>}
        {lead ? <Add id={id} first={!list.length} /> : <Panel><Big>A lead can add kit and hand it out.</Big></Panel>}
      </Stack>
    </Screen>
  );
}

function Hand({ club, a }: { club: number; a: Asset }) {
  const [due, setDue] = useState(toLocal(new Date(Date.now() + 3 * 864e5)));
  const [note, setNote] = useState('');
  const [works, setWorks] = useState(true);
  const { act, error, busy } = useAct();
  if (a.custody || a.status !== 'ok') return <More label={a.custody ? "It's back" : 'It works again'}>
    <Field label="Anything wrong with it?" value={note} set={setNote} maxLength={300} /><Switch on={works} set={setWorks}>It works</Switch><Oops>{error}</Oops>
    <Acts><Btn busy={busy} onClick={() => act(() => api.post(`/clubs/${club}/assets/${a.id}/return`, { condition_note: note, works }), works ? `${a.name} is on the shelf` : `${a.name} is marked broken`)}>Save</Btn></Acts></More>;
  return <More label="Hand it to someone"><Field label="Back by" type="datetime-local" value={due} set={setDue} />
    <PeopleSearch label="Who's taking it?" action="Give it" pick={(p) => act(() => api.post(`/clubs/${club}/assets/${a.id}/take`, { holder_id: p.id, due_at: fromLocal(due) }), `${p.name} has ${a.name}`)} /><Oops>{error}</Oops>
    <TextBtn onClick={() => act(() => api.post(`/clubs/${club}/assets/${a.id}/return`, { works: false }), `${a.name} is marked broken`)}>It's broken</TextBtn></More>;
}

function Add({ id, first }: { id: number; first: boolean }) {
  const [f, setF] = useState({ name: '', category: 'projector', location: '', serial: '', value: '', check: '0' });
  const { act, error, busy } = useAct();
  return <Form panel submit={() => { const { value, check, ...rest } = f; act((key) => api.post(`/clubs/${id}/assets`, { ...rest, value: num(value || '0') || 0, check_every: Number(check) }, key), `${f.name} is listed`).then((r) => r && setF({ ...f, name: '', serial: '', value: '' })); }}>
    <H2>Add something</H2><Field label="What is it?" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} />
    <Field label="Kind" value={f.category} set={(category) => setF({ ...f, category })} options={KIT} hint="Cleo swaps like for like when something breaks." />
    <Field label="Where is it kept?" value={f.location} set={(location) => setF({ ...f, location })} maxLength={80} />
    <Pair><Field label="Serial number" value={f.serial} set={(serial) => setF({ ...f, serial })} maxLength={60} /><Field label="Worth (₹)" value={f.value} set={(value) => setF({ ...f, value })} inputMode="numeric" /></Pair><Field label="Look it over" value={f.check} set={(check) => setF({ ...f, check })} options={CHECKS} />
    <Oops>{error}</Oops><Acts><Submit go={first} busy={busy}>Add it</Submit></Acts></Form>;
}
