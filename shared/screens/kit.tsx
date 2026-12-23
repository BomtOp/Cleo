'use client';
import { cap, type Kit, type Resource, status, time, timeFull } from '@cleo/shared';
import { type ReactNode, useState } from 'react';
import { LaneBar, Shelf } from '@/components/kit-lane';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Links, More, None, Oops, P, Panel, Row, Rows, Stack, Tag, TextBtn, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent, useLive, useMe } from '@/lib/data';
import { useId } from '@/lib/route';

const Q = 15 * 6e4;
const ms = (t: string) => +new Date(t);

export default function KitPage() {
  const id = useId();
  const event = useEvent(id);
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const me = useMe();
  useLive(id);
  const [pick, setPick] = useState<number | null>(null);
  const { act, error } = useAct();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const k = kit.data;
  const working = k?.resources.filter((r) => r.status === 'ok') ?? [];
  const r = k?.resources.find((x) => x.id === pick) ?? working.find((x) => x.kind === 'equipment') ?? working[0];
  const shelf = r ? [r, ...working.filter((x) => x.id !== r.id && x.category !== r.category)].slice(0, 4) : [];
  const broken = k?.resources.filter((x) => x.status !== 'ok') ?? [];
  const over = ['closed', 'cancelled'].includes(event.data?.status ?? '');
  return (
    <Screen height={196} title={manage && !over ? 'Book some kit' : 'Kit and rooms'} event={event.data} needs={[event, kit, me]}
      empty={k && !k.resources.length && { title: 'Bare shelves', say: 'Add what your club owns, even the extension leads. Other clubs can then ask to borrow it.', action: <Btn go href={`/clubs/${event.data?.club.id}/assets`}>Add your first item</Btn> }}
      scene={<Shelf items={shelf} chosen={r?.id} choose={setPick} />}>
      {r && event.data && <Lane key={r.id} id={id} r={r} kit={k!} start={ms(event.data.starts_at)} end={ms(event.data.ends_at)} can={manage && !over}
        choose={<Field label="Room or item" value={r.id} set={(v) => setPick(Number(v))} options={k!.resources.map((x) => [x.id, `${x.name}${x.status === 'ok' ? '' : ' (broken)'}, ${x.owner}`])} />} />}
      <Stack>
        <Panel title="Yours for this event">{k?.bookings.length ? <Rows>{k.bookings.map((b) => { const [s, w] = status('other', b.status); return <Row key={b.id} title={b.resource.name} detail={`${time(b.starts_at)} to ${timeFull(b.ends_at)}, from ${b.resource.owner}`} end={<Tag is={b.resource.status === 'ok' ? s : 'bad'}>{b.resource.status === 'ok' ? w : 'Broken'}</Tag>}>
          {b.status !== 'rejected' && <Links>{manage && <TextBtn onClick={() => act(() => api.del(`/events/${id}/bookings/${b.id}`), `${b.resource.name} is free again`)}>Give it back</TextBtn>}
            {me.data?.campus_role === 'admin' && <Override booking={b.id} name={b.resource.name} />}</Links>}</Row>; })}</Rows> : <None>Nothing booked yet.</None>}<Oops>{error}</Oops></Panel>
        {(!!k?.watch.length || !!broken.length) && <Panel title="Watch out"><Why items={[...(k?.watch.map((w): ['time', string] => ['time', w.text]) ?? []), ...broken.map((b): ['bad', string] => ['bad', `${b.name} is broken`])]} />
          {manage && broken.map((b) => <TextBtn key={b.id} onClick={() => act(() => api.post(`/events/${id}/resources/${b.id}/status`, { status: 'ok' }), `${b.name} works again`)}>{b.name} works again</TextBtn>)}</Panel>}
      </Stack>
    </Screen>
  );
}

function Lane({ id, r, kit, start, end, can, choose }: { id: number; r: Resource; kit: Kit; start: number; end: number; can: boolean; choose: ReactNode }) {
  const from = Math.floor((start - 2 * 36e5) / Q) * Q;
  const to = Math.ceil((end + 36e5) / Q) * Q;
  const [long, setLong] = useState(90);
  const len = Math.min(long * 6e4, to - from);
  const taken = kit.busy.filter((b) => b.resource_id === r.id);
  const hit = (t: number) => taken.find((b) => t < ms(b.ends_at) && t + len > ms(b.starts_at));
  const free = (t: number) => { let best: number | null = null; for (let x = from; x <= to - len; x += Q) if (!hit(x) && (best === null || Math.abs(x - t) < Math.abs(best - t))) best = x; return best; };
  const [at, setAt] = useState(() => free(Math.max(start, Math.ceil(Date.now() / Q) * Q)) ?? from);
  const clash = hit(at);
  const near = clash ? free(at) : null;
  const { act, error, busy, clear } = useAct();
  const words = (t: number) => `${time(new Date(t))} to ${timeFull(new Date(t + len))}`;
  const go = (t: number) => { setAt(t); clear(); };
  return (
    <Panel title={r.name}>
      {choose}
      <P>{[cap(r.category.replace(/_/g, ' ')), r.capacity && `fits ${r.capacity}`, r.location].filter(Boolean).join(', ')}. {r.owner === 'Campus' ? 'Booked straight away.' : `${r.owner} has to say yes.`}</P>
      <LaneBar from={from} to={to} len={len} step={Q} at={at} set={go} snap={(t) => (hit(t) ? free(t) ?? t : t)} bad={!!clash} can={can && r.status === 'ok'} say={`${words(at)}${clash ? `, taken by ${clash.club}` : ''}`}
        taken={taken.map((b) => ({ id: b.id, from: ms(b.starts_at), to: ms(b.ends_at), name: b.mine ? 'You' : b.club }))} />
      {can && (r.status !== 'ok' ? <Big>This is out of service, so nobody can book it.</Big> : <>
        <Field label="For how long?" value={long} set={(v) => { setLong(Number(v)); clear(); }} options={[[30, '30 minutes'], [60, '1 hour'], [90, '1 and a half hours'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']]} />
        <Big>{clash ? `${clash.mine ? 'You already have' : `${clash.club} has`} it until ${timeFull(clash.ends_at)}. ${near !== null ? `The nearest free slot is ${words(near)}.` : 'There is no free slot that long.'}` : `Free from ${words(at)}.`}</Big>
        <Oops>{error}</Oops>
        <Acts>{clash ? <Btn go disabled={near === null} onClick={() => near !== null && go(near)}>{near === null ? 'Nothing free' : `Take ${words(near)}`}</Btn>
          : <Btn go busy={busy} onClick={() => act((key) => api.post(`/events/${id}/bookings`, { resource_id: r.id, starts_at: new Date(at).toISOString(), ends_at: new Date(at + len).toISOString() }, key), (b: { status: string }) => toast(b.status === 'confirmed' ? `${r.name} is yours, ${words(at)}` : `Asked ${r.owner}`))}>{r.owner === 'Campus' ? 'Book' : 'Ask for'} {words(at)}</Btn>}</Acts></>)}
    </Panel>
  );
}

function Override({ booking, name }: { booking: number; name: string }) {
  const [why, setWhy] = useState('');
  const { act, error, busy } = useAct();
  return <More label="Take it back for the campus"><Field label="Why?" value={why} set={setWhy} hint="The organisers see this, and it goes on the record." maxLength={300} /><Oops>{error}</Oops><Acts><Btn busy={busy} disabled={why.trim().length < 5} onClick={() => act(() => api.post(`/bookings/${booking}/override`, { reason: why }), `${name} is free again`)}>Take it back</Btn></Acts></More>;
}
