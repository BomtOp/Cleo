'use client';
import type { Alert } from '@cleo/shared';
import { useState } from 'react';
import { Alarm } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Field, Form, None, Oops, Panel, Pick, Picks, Small, Stack, Submit, TextBtn, TextLink } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const KINDS: [Alert['kind'], string, string][] = [['delay', 'Running late', 'Shows on the event page until you take it down'], ['emergency', 'Emergency', 'Everyone has to say they saw it'], ['news', 'Good to know', 'Lunch is out, a room has moved']];
const READY: Record<string, [string, string][]> = {
  delay: [['Doors open late', 'Grab a drink, we open in 15 minutes.'], ['We start again in 10 minutes', 'Find your seat when you hear the bell.']],
  emergency: [['Someone needs medical help', 'Help is on the way. Please keep the main aisle clear.'], ['Please leave the building calmly', 'Use the nearest exit and meet at the main gate. Follow the crew.'], ['Heavy rain: come inside', 'Outdoor parts are paused. We will say when they start again.']],
  news: [['Lunch is served', 'Head to the lawn.'], ['Last call for photos', 'Add yours to the album before you go.']],
};

/** One message to every ticket holder and everyone working. */
export default function Alerts() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Alert[]>(`/events/${id}/alerts`);
  const [kind, setKind] = useState<Alert['kind']>('delay');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sure, setSure] = useState(false);
  const { act, error, busy } = useAct();
  const send = () => { if (kind === 'emergency' && !sure) return setSure(true); act((key) => api.post(`/events/${id}/alerts`, { kind, title, body }, key), () => { setTitle(''); setBody(''); setSure(false); }); };
  const ready = ['approved', 'live', 'wrap_up'].includes(event.data?.status ?? '');
  return (
    <Screen title="Tell everyone" event={event.data} needs={[event, read]} empty={!ready && event.data && { title: 'Nobody to tell yet', say: 'Once the event is approved you can message everyone who is coming from here.', action: <Btn go href={`/events/${id}`}>Back to the quad</Btn> }}>
      <Panel title="What is it?">
        <Picks>{KINDS.map(([k, t, note]) => <Pick key={k} wide on={kind === k} note={note} onClick={() => { setKind(k); setSure(false); }}>{t}</Pick>)}</Picks>
        <Small>Start from one of these, or write your own.</Small>
        <Chips list={READY[kind].map(([t]) => t)} on={[title]} flip={(t) => { setTitle(t); setBody(READY[kind].find(([x]) => x === t)![1]); setSure(false); }} />
        <Form submit={send}>
          <Field label="In a few words" value={title} set={(v) => { setTitle(v); setSure(false); }} required minLength={3} maxLength={120} />
          <Field label="What should people do?" area value={body} set={setBody} maxLength={400} />
          {sure && <Big>This goes to every phone at the event as an emergency. Is it real?</Big>}
          <Oops>{error}</Oops>
          <Acts>{sure && <Btn small onClick={() => setSure(false)}>Wait</Btn>}<Submit go busy={busy}>{sure ? "Yes, it's real. Send it" : 'Send to everyone'}</Submit></Acts>
        </Form>
      </Panel>
      <Stack>
        <Panel title="Up right now">{read.data?.length ? <Stack>{read.data.map((a) => <Alarm key={a.id} a={a} end={<TextBtn onClick={() => act(() => api.post(`/events/${id}/alerts/${a.id}/clear`), 'Taken down')}>Take down</TextBtn>} />)}</Stack> : <None>Nothing. Guests see a calm page.</None>}</Panel>
        <Panel title="Only the timing changed?"><Small>Move the session on the programme instead. Cleo works out the new times and tells everyone for you.</Small><TextLink href={`/events/${id}/schedule`}>Open the programme</TextLink></Panel>
      </Stack>
    </Screen>
  );
}
