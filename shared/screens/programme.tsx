'use client';
import { cap, type Kit, minutes, plural, type RunItem, time, timeFull } from '@cleo/shared';
import { useState } from 'react';
import { Timetable } from '../parts/timetable';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, fromLocal, Good, More, NameBtn, None, Oops, P, Pair, Panel, Pick, Picks, Small, Submit, Tag, toLocal, Why } from '@/components/ui';
import { api, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Moves = { fits: boolean; extends_booking: boolean; moves: { id: number; title: string; from: string; to: string; minutes: number }[] };

export default function Programme() {
  const id = useId();
  const event = useEvent(id);
  const items = useApi<RunItem[]>(`/events/${id}/schedule`);
  useLive(id);
  const { act, error } = useAct();
  const [chosen, setChosen] = useState<number | null>(null);
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const list = items.data?.filter((i) => i.status !== 'cancelled') ?? [];
  const now = list.find((i) => i.status === 'live');
  const next = list.find((i) => i.status === 'scheduled');
  const focus = list.find((i) => i.id === chosen) ?? now ?? next;
  return (
    <Screen wide title={now ? now.title : next ? `Next: ${next.title}` : list.length ? "That's a wrap" : 'The programme'} event={event.data} needs={[event, items]}
      scene={list.length ? <Bunting poles={list.slice(-6).map((i) => ({ name: i.title.split(/[:,]/)[0], is: i.status === 'done' || i.status === 'live' ? 'ok' : i.readiness?.urgent ? 'bad' : i.readiness?.ready ? 'ok' : 'time' }))} /> : undefined}>
      <Panel title="Running order">
        {list.length ? <Timetable list={list} name={manage ? (i) => <NameBtn onClick={() => setChosen(i.id)}>{i.title}</NameBtn> : undefined}
          flip={manage ? (i) => act(() => api.post(`/events/${id}/schedule/${i.id}/status`, { status: i.status === 'done' ? 'live' : 'done' }), i.status === 'done' ? `${i.title} is back on` : `${i.title} is done`) : undefined}
          detail={(i) => [i.speaker, i.venue, i.status === 'scheduled' && i.readiness?.waiting_for && `Waiting for “${i.readiness.waiting_for}”`].filter(Boolean).join('. ')}
          end={(i) => {
            if (i.status !== 'scheduled') return i.status === 'live' ? <Tag is="ok">On now</Tag> : null;
            const late = +new Date(i.starts_at) < Date.now();
            return <Tag is={late || i.readiness?.urgent ? 'bad' : i.readiness?.ready ? 'ok' : 'time'}>{late ? 'Should have started' : i.readiness?.urgent ? 'Not ready' : i.readiness?.ready ? 'Ready' : 'Getting ready'}</Tag>;
          }} /> : <None>Nothing on the programme yet.{manage && ' Add the first session below.'}</None>}
        <Oops>{error}</Oops>
        {manage && <More label="Add something"><AddItem id={id} after={list.at(-1)?.ends_at ?? event.data!.starts_at} /></More>}
      </Panel>
      {manage && focus && <Control key={focus.id + focus.status + focus.starts_at} id={id} item={focus} />}
    </Screen>
  );
}

function Control({ id, item }: { id: number; item: RunItem }) {
  const { act, error, busy } = useAct();
  const [late, setLate] = useState(0);
  const [look, setLook] = useState<Moves | null>(null);
  const base = `/events/${id}/schedule/${item.id}`;
  const preview = (m: number) => { setLate(m); setLook(null); if (m) act(() => api.post<Moves>(`${base}/shift`, { minutes: m }), (r: Moves) => setLook(r)); };
  return (
    <Panel title={item.title} side>
      <Big>{time(item.starts_at)} to {timeFull(item.ends_at)}{item.venue && `, ${item.venue}`}. {item.speaker}</Big>
      {item.status === 'scheduled' && <>
        {item.readiness && !item.readiness.ready && <Why items={[[item.readiness.urgent ? 'bad' : 'time', `Waiting for “${item.readiness.waiting_for}”`]]} />}
        <P>Running late?</P>
        <Picks>{[10, 20, 40].map((m) => <Pick key={m} on={late === m} onClick={() => preview(late === m ? 0 : m)}>{m} min</Pick>)}</Picks>
        {look && <><Why items={look.moves.map((m) => ['time', `${m.title} moves to ${time(m.to)}, ${m.minutes} min later`])} />
          {look.extends_booking && <Small>The room booking will be made longer to fit.</Small>}{!look.fits && <Oops>Someone else has the room after you, so this doesn't fit.</Oops>}</>}
        <Oops>{error}</Oops>
        <Acts>{late && look?.fits ? <Btn go busy={busy} onClick={() => act(() => api.post(`${base}/shift`, { minutes: late, apply: true }), `${plural(look.moves.length, 'session')} moved`)}>Save new times</Btn>
          : <Btn go busy={busy} onClick={() => act(() => api.post(`${base}/status`, { status: 'live' }), `${item.title} is on`)}>It's starting</Btn>}</Acts>
        <More label="Take it off the programme"><Acts><Btn busy={busy} onClick={() => act(() => api.post(`${base}/status`, { status: 'cancelled' }), `${item.title} is off the programme`)}>Cancel this session</Btn></Acts></More>
      </>}
      {item.status === 'live' && <><P>{minutes(new Date(), item.ends_at) >= 0 ? `${minutes(new Date(), item.ends_at)} min left.` : `${-minutes(new Date(), item.ends_at)} min over.`}</P><Oops>{error}</Oops>
        <Acts><Btn go busy={busy} onClick={() => act(() => api.post(`${base}/status`, { status: 'done' }), `${item.title} is done`)}>Done, next</Btn></Acts></>}
      {item.status === 'done' && <Good>This one is finished. Untick it if that's wrong.</Good>}
    </Panel>
  );
}

function AddItem({ id, after }: { id: number; after: string }) {
  const kit = useApi<Kit>(`/events/${id}/resources`);
  const [f, setF] = useState({ title: '', speaker: '', room: '', starts: toLocal(after), ends: toLocal(new Date(+new Date(after) + 30 * 6e4)) });
  const { act, error, busy } = useAct();
  const rooms = kit.data?.resources.filter((r) => r.kind === 'venue') ?? [];
  return (
    <Form submit={() => { act(() => api.post(`/events/${id}/schedule`, { title: f.title, speaker: f.speaker, resource_id: Number(f.room) || null, starts_at: fromLocal(f.starts), ends_at: fromLocal(f.ends) }), `${cap(f.title)} is on the programme`); }}>
      <Field label="What is it?" value={f.title} set={(title) => setF({ ...f, title })} required maxLength={120} />
      <Field label="Who's on? (optional)" value={f.speaker} set={(speaker) => setF({ ...f, speaker })} maxLength={80} />
      <Field label="Where?" value={f.room} set={(room) => setF({ ...f, room })} options={[['', 'Decide later'], ...rooms.map((r): [number, string] => [r.id, r.name])]} />
      <Pair><Field label="Starts" type="datetime-local" value={f.starts} set={(starts) => setF({ ...f, starts })} required /><Field label="Ends" type="datetime-local" value={f.ends} set={(ends) => setF({ ...f, ends })} required /></Pair>
      <Oops>{error}</Oops><Acts><Submit busy={busy}>Add it</Submit></Acts>
    </Form>
  );
}
