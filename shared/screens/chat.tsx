'use client';
import { first, type Message, plural } from '@cleo/shared';
import { useState } from 'react';
import { Alarms, Bubble, Talk } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Field, Form, Links, None, Oops, Panel, Small, Stack, Submit, TextBtn, TextLink, Why } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';
import type { Alert } from '@cleo/shared';

const QUICK = ['All good here', 'On my way', 'Running late', 'Need a hand', 'Done, what next?'];

/** Where the people working on an event keep each other posted. */
export default function Chat() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Message[]>(`/events/${id}/chat`, 3000);
  const alerts = useApi<Alert[]>(`/events/${id}/alerts`, 15000);
  const [text, setText] = useState('');
  const { act, error, busy } = useAct();
  const list = read.data ?? [];
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const check = [...list].reverse().find((m) => m.is_check);
  const send = (say: string, is_check = false) => act((key) => api.post(`/events/${id}/chat`, { text: say, is_check }, key), () => { if (say === text) setText(''); });
  return (
    <Screen wide title="Crew chat" event={event.data} needs={[event, read]}>
      <Alarms list={alerts.data} />
      <Panel>
        {list.length ? <Talk last={list.at(-1)?.id ?? 0}>{list.map((m) => <Bubble key={m.id} id={m.user.id} name={m.user.organiser ? `${m.user.name} (organiser)` : m.user.name} mine={m.mine} at={m.created_at} loud={m.is_check}>
          {m.is_check ? <Check id={id} m={m} /> : m.text}</Bubble>)}</Talk> : <None>Quiet so far. Say hello, or say how it's going where you are.</None>}
        <Chips list={QUICK} on={[]} flip={(t) => send(t)} />
        <Form submit={() => { if (text.trim()) send(text); }}>
          <Field label="Your message" value={text} set={setText} maxLength={500} autoComplete="off" />
          <Oops>{error}</Oops><Acts><Submit go busy={busy} disabled={!text.trim()}>Send</Submit></Acts>
        </Form>
        {list.at(-1)?.mine && <Links><TextBtn onClick={() => act(() => api.del(`/events/${id}/chat/${list.at(-1)!.id}`), 'Taken back')}>Take back my last message</TextBtn></Links>}
      </Panel>
      <Stack side>
        {manage && <Panel title="Everything to plan?"><Big>Ask the whole crew at once. They answer with one tap.</Big><Acts><Btn busy={busy} onClick={() => send('Everything OK where you are?', true)}>Ask everyone</Btn></Acts></Panel>}
        {check && <Panel title="Last check"><Tally m={check} /></Panel>}
        <Panel title="Bigger than a message?"><Small>A chat can be missed. Report it and Cleo works out who it affects and who can step in.</Small><TextLink href={`/events/${id}/report`}>Report a problem</TextLink></Panel>
      </Stack>
    </Screen>
  );
}

function Tally({ m }: { m: Message }) {
  const ok = m.answers.filter((a) => a.ok);
  const no = m.answers.filter((a) => !a.ok);
  if (!m.answers.length) return <Small>No answers yet.</Small>;
  return <Why items={[...(no.length ? [['bad', `${no.map((a) => first(a.name)).join(', ')} ${no.length === 1 ? 'needs' : 'need'} a hand`] as ['bad', string]] : []), ...(ok.length ? [['ok', `${plural(ok.length, 'person', 'people')} all good: ${ok.map((a) => first(a.name)).join(', ')}`] as ['ok', string]] : [])]} />;
}
function Check({ id, m }: { id: number; m: Message }) {
  const { act, error, busy } = useAct();
  const answer = (ok: boolean) => act(() => api.post(`/events/${id}/chat/${m.id}/answer`, { ok }), ok ? 'Thanks. Good to know' : 'Organisers have been told');
  return <><Big>{m.text}</Big><Tally m={m} />{!m.mine && <Acts><Btn small busy={busy} onClick={() => answer(false)}>Need a hand</Btn><Btn small busy={busy} onClick={() => answer(true)}>All good</Btn></Acts>}<Oops>{error}</Oops></>;
}
