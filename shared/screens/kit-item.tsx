'use client';
import { cap, date, KIT, rupees, status, when } from '@cleo/shared';
import { useState } from 'react';
import { CHECKS } from '../parts/checks';
import { num } from '../parts/num';
import { PageCode } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Good, More, None, Oops, Pair, Panel, Row, Rows, Small, Stack, Submit, Tag, Time, Why } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Item = { id: number; tag: string; name: string; kind: string; category: string; location: string; status: string; condition: string; serial: string; value: number; check_every: number; checked_at: string | null; check_due: boolean;
  club: { id: number; name: string } | null; can_manage: boolean; inside: boolean; mine: boolean; custody: { holder: string; due_at: string; overdue: boolean } | null;
  bookings: { id: number; event: string; starts_at: string; ends_at: string; status: string }[]; history: { kind: string; note: string; cost: number; by: string | null; at: string }[]; spent: number };
const DID: Record<string, string> = { added: 'Added', out: 'Handed out', back: 'Came back', damaged: 'Damaged', missing: 'Went missing', repair: 'Sent for repair', repaired: 'Repaired', found: 'Found', checked: 'Checked' };

/** Where the sticker's code leads: what it is, who has it, when it's free and everything that has happened to it. */
export default function KitItem() {
  const id = useId();
  const read = useApi<Item>(`/kit/${id}`, 20000);
  const i = read.data;
  const club = useClub(i?.inside ? i.club?.id : undefined);
  const next = i?.bookings.filter((b) => +new Date(b.ends_at) > Date.now()) ?? [];
  const [is, word] = status('other', i && i.status !== 'ok' && ['damaged', 'missing', 'repair'].includes(i.condition) ? i.condition : i?.status ?? '');
  return <Screen title={i?.name ?? ''} needs={[read]} club={club.data} height={0}>{i && <>
    <Stack>
      <Panel title={i.tag}><Tag is={is}>{word}</Tag>
        <Big>{i.custody ? `${i.mine ? 'You have it' : `With ${i.custody.holder}`}, due back ${when(i.custody.due_at)}.` : i.status === 'ok' ? `On the shelf${i.location ? ` at ${i.location}` : ''}.` : 'Not in use just now.'}</Big>
        <Small>{[KIT.find(([k]) => k === i.category)?.[1] ?? cap(i.category.replace(/_/g, ' ')), i.club && `Owned by ${i.club.name}`, i.serial && `Serial ${i.serial}`, i.inside && !!i.value && `Worth ${rupees(i.value)}`].filter(Boolean).join('. ')}</Small>
        {i.custody?.overdue && <Why items={[['bad', 'It should be back by now']]} />}{i.check_due && <Why items={[['time', i.checked_at ? `Last checked ${date(i.checked_at)}. It's due again` : 'Never checked']]} />}
        {(i.can_manage || i.mine) && <Say i={i} />}</Panel>
      {i.can_manage && <Panel title="Its details"><More label="Change them"><Details key={i.id} i={i} /></More></Panel>}
    </Stack>
    <Stack>
      <Panel title="When it's booked">{next.length ? <Rows>{next.map((b) => { const [m, w] = status('other', b.status); return <Row key={b.id} title={b.event} detail={`${when(b.starts_at)} to ${when(b.ends_at)}`} end={<Tag is={m}>{w}</Tag>} />; })}</Rows> : <Good>Free. Nobody has booked it.</Good>}</Panel>
      {i.inside && <Panel title="What has happened to it">{!!i.spent && <Small>{`${rupees(i.spent)} spent looking after it.`}</Small>}{i.history.length ? <Rows>{i.history.map((h, n) => <Row key={n} title={DID[h.kind] ?? cap(h.kind)} detail={`${date(h.at)}${h.by ? `, by ${h.by}` : ''}${h.note ? `. ${h.note}` : ''}`} end={h.cost ? <Time>{rupees(h.cost)}</Time> : null} />)}</Rows> : <None>Nothing written down yet.</None>}</Panel>}
      {i.inside && <Panel title="Its sticker"><PageCode path={`/kit/${i.id}`} label={`${i.name}, ${i.tag}`} /><Small>Stick it on. Scanning it opens this page.</Small></Panel>}
    </Stack></>}</Screen>;
}

function Say({ i }: { i: Item }) {
  const down = i.status !== 'ok';
  const kinds: [string, string][] = !i.can_manage ? [['damaged', "It's damaged"], ['missing', "I can't find it"]] : down ? [['repaired', "It's repaired"], ['found', 'We found it'], ...(i.condition === 'repair' ? [] : [['repair', 'Sent for repair']] as [string, string][])] : [['checked', 'Checked, all fine'], ['damaged', "It's damaged"], ['missing', "It's missing"], ['repair', 'Sent for repair']];
  const [f, setF] = useState({ kind: '', note: '', cost: '' });
  const kind = kinds.some(([k]) => k === f.kind) ? f.kind : kinds[0][0];
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/kit/${i.id}/report`, { kind, note: f.note, cost: i.can_manage ? num(f.cost || '0') || 0 : 0 }), 'Written down').then((r) => r && setF({ kind: '', note: '', cost: '' })); }}>
    <Field label="What happened?" value={kind} set={(k) => setF({ ...f, kind: k })} options={kinds} /><Field label="Anything to add?" value={f.note} set={(note) => setF({ ...f, note })} maxLength={300} />
    {i.can_manage && ['repair', 'repaired', 'checked'].includes(kind) && <Field label="What it cost (₹)" value={f.cost} set={(cost) => setF({ ...f, cost })} inputMode="numeric" />}
    <Oops>{error}</Oops><Acts><Submit go busy={busy}>Write it down</Submit></Acts></Form>;
}

function Details({ i }: { i: Item }) {
  const [f, setF] = useState({ name: i.name, category: i.category, location: i.location, serial: i.serial, value: String(i.value || ''), check: String(i.check_every), condition: ['new', 'good', 'worn'].includes(i.condition) ? i.condition : 'good' });
  const { act, error, busy } = useAct();
  const { check, value, condition, ...rest } = f;
  const known = <T extends string>(list: [T, string][], v: T): [T, string][] => (list.some(([k]) => k === v) ? list : [...list, [v, cap(v.replace(/_/g, ' '))]]);
  return <Form submit={() => { act(() => api.put(`/kit/${i.id}`, { ...rest, value: num(value || '0') || 0, check_every: Number(check), condition: i.status === 'ok' ? condition : null }), 'Saved'); }}>
    <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} /><Pair><Field label="Kind" value={f.category} set={(category) => setF({ ...f, category })} options={known(KIT, f.category)} /><Field label="Kept at" value={f.location} set={(location) => setF({ ...f, location })} maxLength={80} /></Pair>
    <Pair><Field label="Serial number" value={f.serial} set={(serial) => setF({ ...f, serial })} maxLength={60} /><Field label="Worth (₹)" value={f.value} set={(v) => setF({ ...f, value: v })} inputMode="numeric" /></Pair>
    <Pair><Field label="Look it over" value={f.check} set={(c) => setF({ ...f, check: c })} options={CHECKS.some(([k]) => k === f.check) ? CHECKS : [...CHECKS, [f.check, `Every ${f.check} days`]]} />{i.status === 'ok' && <Field label="Condition" value={f.condition} set={(c) => setF({ ...f, condition: c })} options={[['new', 'New'], ['good', 'Good'], ['worn', 'Worn']]} />}</Pair>
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Save</Submit></Acts></Form>;
}
