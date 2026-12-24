'use client';
import { away, plural } from '@cleo/shared';
import { useState } from 'react';
import { atLeast } from '../parts/club-role';
import { num } from '../parts/num';
import { Screen } from '@/components/screen';
import { Acts, Field, Form, H2, Meter, More, None, Oops, Pair, Panel, Row, Rows, Small, Stack, Submit, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Item = { id: number; name: string; unit: string; amount: number; low_at: number; low: boolean; location: string };
type Stock = { items: Item[]; moves: { id: number; item: string; change: number; note: string; event: string | null; by: string | null; at: string }[]; events: { id: number; name: string }[] };

/** Things that get used up: tape, badges, batteries. */
export default function ClubStock() {
  const id = useId();
  const club = useClub(id);
  const read = useApi<Stock>(`/clubs/${id}/stock`);
  const lead = atLeast(club.data, 'lead');
  const [low, setLow] = useState('');
  const s = read.data;
  const few = s?.items.filter((i) => i.low) ?? [];
  const list = low ? few : s?.items ?? [];
  return <Screen club={club.data} title={few.length ? `${plural(few.length, 'thing')} running low` : 'Supplies'} needs={[club, read]}>{s && <>
    <Panel title="In the cupboard">{s.items.length > 3 && <Field label="Show" value={low} set={setLow} options={[['', 'Everything'], ['low', 'Running low']]} />}
      {list.length ? <Rows>{list.map((i) => <Row key={i.id} title={i.name} detail={`${i.location || 'No place written down'}. Low at ${i.low_at}`} end={<Tag is={i.low ? 'bad' : 'ok'}>{`${i.amount} ${i.unit}`}</Tag>}>
        <Meter part={i.amount} of={Math.max(i.amount, i.low_at * 3, 1)} label={`${i.amount} ${i.unit} left`} /><Move i={i} lead={lead} events={s.events} /></Row>)}</Rows> : <None>{s.items.length ? 'Nothing is running low.' : 'Nothing listed yet.'}</None>}</Panel>
    <Stack>
      {lead && <Add id={id} first={!s.items.length} />}
      <Panel title="In and out">{s.moves.length ? <Rows>{s.moves.map((m) => <Row key={m.id} title={`${m.change > 0 ? '+' : '−'}${Math.abs(m.change)} ${m.item}`} detail={`${[m.note, m.event].filter(Boolean).join(', ') || 'No note'}. ${m.by ?? 'Someone'}, ${away(m.at)}`} />)}</Rows> : <None>Nothing has moved yet.</None>}</Panel>
    </Stack></>}</Screen>;
}

function Move({ i, lead, events }: { i: Item; lead: boolean; events: Stock['events'] }) {
  const [f, setF] = useState({ way: 'out', many: '', note: '', event: '' });
  const { act, error, busy } = useAct();
  const n = num(f.many);
  const out = !lead || f.way === 'out';
  return <More label={lead ? 'Take some or add some' : 'Take some'}><Form submit={() => { act((key) => api.post(`/stock/${i.id}/move`, { change: out ? -n : n, note: f.note, event_id: out ? Number(f.event) || null : null }, key), 'Counted').then((r) => r && setF({ ...f, many: '', note: '' })); }}>
    <Pair>{lead && <Field label="Which way?" value={f.way} set={(way) => setF({ ...f, way })} options={[['out', 'Taking out'], ['in', 'Putting in']]} />}<Field label={`How many ${i.unit}?`} value={f.many} set={(many) => setF({ ...f, many })} inputMode="numeric" /></Pair>
    {out && !!events.length && <Field label="For which event?" value={f.event} set={(event) => setF({ ...f, event })} options={[['', 'None'], ...events.map((e): [number, string] => [e.id, e.name])]} />}
    <Field label="Note" value={f.note} set={(note) => setF({ ...f, note })} maxLength={120} /><Oops>{error}</Oops><Acts><Submit busy={busy} disabled={!(n > 0)}>Save</Submit></Acts></Form>
    {lead && <TextBtn onClick={() => act(() => api.del(`/stock/${i.id}`), `${i.name} is off the list`)}>Take it off the list</TextBtn>}</More>;
}

function Add({ id, first }: { id: number; first: boolean }) {
  const [f, setF] = useState({ name: '', unit: 'pieces', amount: '', low: '', location: '' });
  const { act, error, busy } = useAct();
  const [bad, setBad] = useState('');
  return <Form panel submit={() => { const [amount, low_at] = [num(f.amount || '0'), num(f.low || '0')]; if (!(amount >= 0) || !(low_at >= 0)) return setBad('Use numbers for the counts, like 40.'); setBad('');
    act((key) => api.post(`/clubs/${id}/stock`, { name: f.name, unit: f.unit, amount, low_at, location: f.location }, key), `${f.name} is listed`).then((r) => r && setF({ ...f, name: '', amount: '', low: '' })); }}>
    <H2>Add something</H2><Field label="What is it?" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={60} placeholder="Gaffer tape" />
    <Pair><Field label="How many?" value={f.amount} set={(amount) => setF({ ...f, amount })} inputMode="numeric" /><Field label="Counted in" value={f.unit} set={(unit) => setF({ ...f, unit })} required maxLength={20} /></Pair>
    <Pair><Field label="Warn us at" value={f.low} set={(low) => setF({ ...f, low })} inputMode="numeric" /><Field label="Kept at" value={f.location} set={(location) => setF({ ...f, location })} maxLength={80} /></Pair>
    <Small>Leads get a message when it runs low.</Small><Oops>{bad || error}</Oops><Acts><Submit go={first} busy={busy}>Add it</Submit></Acts></Form>;
}
