'use client';
import { away, type Kit, type Status, type Zone } from '@cleo/shared';
import { useRef, useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Mark, Meter, More, None, Oops, Panel, Row, Rows, Tag, Why } from '@/components/ui';
import { api, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';
import { clamp } from '@/lib/spring';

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
  const [drag, setDrag] = useState<{ id: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const { act, error, busy: saving } = useAct();
  const [count, setCount] = useState('');
  const role = event.data?.my_role ?? '';
  const manage = ['lead', 'organiser'].includes(role);
  const list = zones.data ?? [];
  const z = list.find((x) => x.id === pick) ?? list[0];
  const packed = list.filter((x) => busy(x)[0] === 'bad').length;

  function start(e: React.PointerEvent<HTMLButtonElement>, zone: Zone) {
    setPick(zone.id);
    setCount('');
    if (!edit) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const [x0, y0, r] = [e.clientX, e.clientY, box.current!.getBoundingClientRect()];
    const to = (q: PointerEvent) => ({ id: zone.id, x: Math.round(clamp(zone.x + ((q.clientX - x0) / r.width) * 100, 0, 100 - zone.w)), y: Math.round(clamp(zone.y + ((q.clientY - y0) / r.height) * 100, 0, 100 - zone.h)) });
    el.onpointermove = (q) => setDrag(to(q));
    el.onpointerup = el.onpointercancel = async (q) => { el.onpointermove = el.onpointerup = el.onpointercancel = null; const end = to(q); if (end.x !== zone.x || end.y !== zone.y) await act(() => api.patch(`/events/${id}/map/${zone.id}`, { x: end.x, y: end.y })); setDrag(null); };
  }
  return (
    <Screen title={packed ? `${packed} packed ${packed > 1 ? 'spots' : 'spot'}` : 'The place right now'} event={event.data} needs={[event, zones]}
      empty={zones.data && !list.length && !manage && { title: 'No map yet', say: "The organisers haven't drawn one." }}>
      <Panel title="Map">
        {list.length ? <div className="map" ref={box}>{list.map((x) => { const [s] = busy(x); const p = drag?.id === x.id ? drag : x; return <button key={x.id} type="button" className={`zone ${s === 'bad' ? 'bad' : ''}`} aria-pressed={z?.id === x.id} style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${x.w}%`, height: `${x.h}%`, cursor: edit ? 'grab' : 'pointer' }} onPointerDown={(e) => start(e, x)} onClick={() => setPick(x.id)}>
          <span style={{ display: 'flex', gap: 5 }}><Mark is={s} />{x.name}</span>{x.crowd?.count != null && <i style={{ '--f': `${Math.min(100, (x.crowd.count / x.crowd.capacity) * 100)}%` } as React.CSSProperties} />}</button>; })}</div> : <None>A blank field. Add your first spot below.</None>}
        <small style={{ marginTop: 10 }}>Counts are typed in by people on the spot. Nobody's phone is tracked.</small>
        {manage && <Acts><Btn aria-pressed={edit} onClick={() => setEdit(!edit)}>{edit ? 'Done moving' : 'Move things'}</Btn></Acts>}
        {manage && <More label="Add a spot"><AddZone id={id} /></More>}
      </Panel>
      <div className="stack">
        {z && <Panel title={z.name}>
          <p className="big">{z.next ? `${z.next} is on or up next.` : 'Nothing on the programme here.'}</p>
          {!!z.problems.length && <Why items={z.problems.map((p) => ['bad', p])} />}
          {z.crowd ? <><Meter part={z.crowd.count ?? 0} of={z.crowd.capacity} label={`${z.crowd.count ?? 0} of ${z.crowd.capacity} people`} /><p>{z.crowd.count === null ? `Room for ${z.crowd.capacity}. Nobody has counted yet.` : `${z.crowd.count} of ${z.crowd.capacity} people. ${z.crowd.by} counted ${away(z.crowd.at!)}.`}</p>
            {role !== 'faculty' && <form onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/events/${id}/map/${z.id}/crowd`, { count: Number(count) }), () => setCount('')); }}><Field label="How many are here now?" type="number" min={0} max={50000} value={count} set={setCount} required /><Oops>{error}</Oops><Acts><button className="btn go" aria-busy={saving}>Save the count</button></Acts></form>}</> : <None>This spot doesn't track a crowd.</None>}
          {busy(z)[0] === 'bad' && <Acts><Btn href={`/events/${id}/report`}>Find a fix</Btn></Acts>}
        </Panel>}
        <Panel title="Every spot"><Rows>{list.map((x) => { const [s, w] = busy(x); return <Row key={x.id} title={x.name} detail={x.crowd?.count != null ? `${x.crowd.count} of ${x.crowd.capacity}` : x.next} end={<Tag is={s}>{w}</Tag>} />; })}</Rows></Panel>
      </div>
    </Screen>
  );
}

function AddZone({ id }: { id: number }) {
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const [f, setF] = useState({ name: '', kind: 'room', room: '', cap: '' });
  const { act, error, busy: saving } = useAct();
  return <form onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/events/${id}/map`, { name: f.name, kind: f.kind, x: 38, y: 40, w: 24, h: 20, resource_id: Number(f.room) || null, crowd_capacity: Number(f.cap) || null }), `${f.name} is on the map. Move it into place`); }}>
    <Field label="What's here?" value={f.name} set={(name) => setF({ ...f, name })} required maxLength={40} />
    <div className="pair"><Field label="Kind" value={f.kind} set={(kind) => setF({ ...f, kind })} options={KINDS} /><Field label="Room for (optional)" type="number" min={1} value={f.cap} set={(cap) => setF({ ...f, cap })} /></div>
    <Field label="Which booked room is it?" value={f.room} set={(room) => setF({ ...f, room })} options={[['', 'None'], ...(kit.data?.resources ?? []).filter((r) => r.kind === 'venue').map((r): [number, string] => [r.id, r.name])]} />
    <Oops>{error}</Oops><Acts><button className="btn" aria-busy={saving}>Add it</button></Acts></form>;
}
