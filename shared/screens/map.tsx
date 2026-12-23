'use client';
import { away, type Kit, type Status, type Zone } from '@cleo/shared';
import { useState } from 'react';
import { VenueMap } from '@/components/venue-map';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Meter, More, None, Oops, P, Pair, Panel, Row, Rows, Small, Stack, Submit, Tag, Why } from '@/components/ui';
import { api, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

const KINDS: [string, string][] = [['stage', 'Stage'], ['room', 'Room'], ['desk', 'Desk'], ['gate', 'Gate'], ['food', 'Food'], ['help', 'Help']];
function busy(z: Zone): [Status, string] {
  if (z.problems.length) return ['bad', 'Problem here'];
  if (!z.crowd) return ['ok', 'Open'];
  if (z.crowd.count === null) return ['time', 'Not counted'];
  const full = z.crowd.count / z.crowd.capacity;
  return full >= 0.9 ? ['bad', 'Packed'] : full >= 0.6 ? ['time', 'Busy'] : ['ok', 'Quiet'];
}

export default function MapPage() {
  const id = useId();
  const event = useEvent(id);
  const zones = useApi<Zone[]>(`/events/${id}/map`);
  useLive(id);
  const [pick, setPick] = useState<number | null>(null);
  const [edit, setEdit] = useState(false);
  const { act, error, busy: saving } = useAct();
  const [count, setCount] = useState('');
  const role = event.data?.my_role ?? '';
  const manage = ['lead', 'organiser'].includes(role);
  const list = zones.data ?? [];
  const z = list.find((x) => x.id === pick) ?? list[0];
  const packed = list.filter((x) => busy(x)[0] === 'bad').length;

  return (
    <Screen title={packed ? `${packed} packed ${packed > 1 ? 'spots' : 'spot'}` : 'The place right now'} event={event.data} needs={[event, zones]}
      empty={zones.data && !list.length && !manage && { title: 'No map yet', say: "The organisers haven't drawn one." }}>
      <Panel title="Map">
        {list.length ? <VenueMap zones={list.map((x) => ({ ...x, mark: busy(x)[0] }))} chosen={z?.id} choose={(i) => { setPick(i); setCount(''); }} edit={edit} move={(i, x, y) => act(() => api.patch(`/events/${id}/map/${i}`, { x, y }))} /> : <None>A blank field. Add your first spot below.</None>}
        <Small>Counts are typed in by people on the spot. Nobody's phone is tracked.</Small>
        {manage && <Acts><Btn onClick={() => setEdit(!edit)}>{edit ? 'Done moving' : 'Move things'}</Btn></Acts>}
        {manage && <More label="Add a spot"><AddZone id={id} /></More>}
      </Panel>
      <Stack>
        {z && <Panel title={z.name}>
          <Big>{z.next ? `${z.next} is on or up next.` : 'Nothing on the programme here.'}</Big>
          {!!z.problems.length && <Why items={z.problems.map((p) => ['bad', p])} />}
          {z.crowd ? <><Meter part={z.crowd.count ?? 0} of={z.crowd.capacity} label={`${z.crowd.count ?? 0} of ${z.crowd.capacity} people`} /><P>{z.crowd.count === null ? `Room for ${z.crowd.capacity}. Nobody has counted yet.` : `${z.crowd.count} of ${z.crowd.capacity} people. ${z.crowd.by} counted ${away(z.crowd.at!)}.`}</P>
            {role !== 'faculty' && <Form submit={() => { act(() => api.post(`/events/${id}/map/${z.id}/crowd`, { count: Number(count) }), () => setCount('')); }}><Field label="How many are here now?" type="number" min={0} max={50000} value={count} set={setCount} required /><Oops>{error}</Oops><Acts><Submit go busy={saving}>Save the count</Submit></Acts></Form>}</> : <None>This spot doesn't track a crowd.</None>}
          {busy(z)[0] === 'bad' && <Acts><Btn href={`/events/${id}/report`}>Find a fix</Btn></Acts>}
        </Panel>}
        <Panel title="Every spot"><Rows>{list.map((x) => { const [s, w] = busy(x); return <Row key={x.id} title={x.name} detail={x.crowd?.count != null ? `${x.crowd.count} of ${x.crowd.capacity}` : x.next} end={<Tag is={s}>{w}</Tag>} />; })}</Rows></Panel>
      </Stack>
    </Screen>
  );
}

function AddZone({ id }: { id: number }) {
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const [f, setF] = useState({ name: '', kind: 'room', room: '', cap: '' });
  const { act, error, busy: saving } = useAct();
  return <Form submit={() => { act(() => api.post(`/events/${id}/map`, { name: f.name, kind: f.kind, x: 38, y: 40, w: 24, h: 20, resource_id: Number(f.room) || null, crowd_capacity: Number(f.cap) || null }), `${f.name} is on the map. Move it into place`); }}>
    <Field label="What's here?" value={f.name} set={(name) => setF({ ...f, name })} required maxLength={40} />
    <Pair><Field label="Kind" value={f.kind} set={(kind) => setF({ ...f, kind })} options={KINDS} /><Field label="Room for (optional)" type="number" min={1} value={f.cap} set={(cap) => setF({ ...f, cap })} /></Pair>
    <Field label="Which booked room is it?" value={f.room} set={(room) => setF({ ...f, room })} options={[['', 'None'], ...(kit.data?.resources ?? []).filter((r) => r.kind === 'venue').map((r): [number, string] => [r.id, r.name])]} />
    <Oops>{error}</Oops><Acts><Submit busy={saving}>Add it</Submit></Acts></Form>;
}
