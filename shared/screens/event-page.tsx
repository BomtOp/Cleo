'use client';
import type { EventDetail } from '@cleo/shared';
import { useState } from 'react';
import { ShareEvent } from '../parts/share';
import { PickPhoto, Poster } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Chips, Face, Field, Form, Good, None, Oops, Panel, Row, Rows, Small, Stack, Submit, Switch, TextBtn, TextLink } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const USUAL = ['College ID', 'Your ticket on your phone', 'Water bottle', 'Laptop and charger', 'Comfortable shoes', 'Umbrella', 'Notebook and pen', 'A friend'];

/** What guests see: the poster, the words, and what to carry. */
export default function EventPage() {
  const id = useId();
  const event = useEvent(id);
  return <Screen title="What guests see" event={event.data} needs={[event]}>{event.data && <Editor key={id} e={event.data} />}</Screen>;
}

function Editor({ e }: { e: EventDetail }) {
  const manage = ['lead', 'organiser'].includes(e.my_role);
  const [summary, setSummary] = useState(e.summary);
  const [thing, setThing] = useState('');
  const poster = useAct();
  const words = useAct();
  const { act, error } = useAct();
  const bring = (list: string[]) => act(() => api.patch(`/events/${e.id}`, { bring: list }));
  const add = (x: string) => x.trim() && !e.bring.includes(x.trim()) && bring([...e.bring, x.trim()]);
  return <>
    <Stack>
      <Poster e={{ ...e, colour: e.club.colour }} big />
      {manage && <Panel title={e.poster ? 'Your poster' : 'Got a poster?'}>
        <Small>{e.poster ? 'This is what people see everywhere in Cleo.' : "Cleo drew this one for you. Upload your own and it takes over. Tall pictures look best."}</Small><Oops>{poster.error}</Oops>
        <Acts>{!!e.poster && <Btn small busy={poster.busy} onClick={() => poster.act(() => api.del(`/events/${e.id}/poster`), 'Back to the one Cleo drew')}>Remove</Btn>}<PickPhoto go busy={poster.busy} pick={(data) => poster.act(() => api.put(`/events/${e.id}/poster`, { data }), 'Your poster is up')}>{e.poster ? 'Change it' : 'Upload a poster'}</PickPhoto></Acts></Panel>}
    </Stack>
    <Stack>
      <Panel title="What to carry">
        {e.bring.length ? <Rows>{e.bring.map((x) => <Row key={x} title={x} end={manage && <TextBtn onClick={() => bring(e.bring.filter((y) => y !== x))}>Remove</TextBtn>} />)}</Rows> : <None>Nothing yet. Guests see this as a bag they can tick off.</None>}
        {manage && <><Chips list={USUAL.filter((x) => !e.bring.includes(x))} on={[]} flip={add} /><Form submit={() => { add(thing); setThing(''); }}><Field label="Something else" value={thing} set={setThing} maxLength={60} /><Oops>{error}</Oops><Acts><Submit>Add it</Submit></Acts></Form></>}
      </Panel>
      <Panel title="In your words">
        {manage ? <Form submit={() => { words.act(() => api.patch(`/events/${e.id}`, { summary }), 'Saved'); }}><Field label="What is it, and who is it for?" area value={summary} set={setSummary} maxLength={1000} /><Oops>{words.error}</Oops><Acts><Submit busy={words.busy} disabled={summary === e.summary}>Save</Submit></Acts></Form> : <Good>{e.summary}</Good>}
        {manage && <Switch on={e.registration_open} set={(registration_open) => act(() => api.patch(`/events/${e.id}`, { registration_open }), registration_open ? 'People can get seats' : 'No new seats for now')}>People can get a seat</Switch>}
      </Panel>
      <Panel title="Show it off">{['draft', 'proposed'].includes(e.status) ? <Small>The page opens to everyone once the event is approved.</Small> : <><Small>Anyone with the link can open the page, even without an account.</Small><Acts><Btn href={`/e/${e.slug}`}>See the page</Btn></Acts></>}
        <TextLink href={`/events/${e.id}/album`}>Open the album</TextLink></Panel>
      {!['draft', 'proposed'].includes(e.status) && <><ShareEvent e={{ ...e, colour: e.club.colour }} signedIn />{manage && <Spreading id={e.id} />}</>}
    </Stack>
  </>;
}

/** Whose links are bringing people in. */
function Spreading({ id }: { id: number }) {
  const { data } = useApi<{ name: string; user_id: number; visits: number; joined: number }[]>(`/events/${id}/shares`);
  if (!data?.length) return null;
  return <Panel title="Who's spreading the word"><Rows>{data.slice(0, 10).map((x) => <Row key={x.user_id} lead={<Face id={x.user_id} />} title={x.name} detail={`${x.visits} came to look`} end={`${x.joined} got a seat`} />)}</Rows></Panel>;
}
