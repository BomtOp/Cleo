'use client';
import { away, first, plural, type Passport, type Shift, type ShiftNote, status, time, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { PeopleSearch } from '../parts/people-search';
import { Swipe } from '@/components/swipe';
import { Person, Screen, Set } from '@/components/screen';
import { Acts, Big, Btn, Field, Flex, Form, More, NameLink, None, Oops, P, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn, TextLink, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useMe } from '@/lib/data';

type Swap = { id: number; from: string; reason: string; task: string; starts_at: string; ends_at: string };

export default function MyShifts() {
  const me = useMe();
  const read = useApi<Shift[]>('/me/shifts');
  const swaps = useApi<Swap[]>('/me/swaps');
  const pass = useApi<Passport>('/me/passport');
  const { act, error, busy } = useAct();
  const all = read.data ?? [];
  const offers = all.filter((s) => s.status === 'offered');
  const now = all.filter((s) => s.status === 'active');
  const later = all.filter((s) => s.status === 'accepted' && +new Date(s.ends_at) > Date.now());
  const next = now[0] ?? later[0];
  const title = offers.length ? 'Can you do this?' : now.length ? "You're checked in" : later.length ? `Next: ${later[0].task.title}` : swaps.data?.length ? 'Can you swap?' : 'No shifts yet';
  return (
    <Screen title={title} needs={[me, read, swaps, pass]} scene={me.data && <Set><Person id={me.data.id} x={18} name={first(me.data.name)} wave={!!offers.length} /></Set>}>
      <Stack>
        {offers.map((s, i) => <Offer key={s.id} s={s} go={!i} />)}
        {swaps.data?.map((s) => <Panel key={s.id} title={`${first(s.from)} asks for a swap`}><Big>{s.task}, {time(s.starts_at)} to {timeFull(s.ends_at)}.</Big>{s.reason && <P>“{s.reason}”</P>}<Small>An organiser has the last word.</Small><Oops>{error}</Oops>
          <Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/swaps/${s.id}/answer`, { accept: false }), `${first(s.from)} keeps it`)}>Can't</Btn><Btn go={!offers.length} busy={busy} onClick={() => act(() => api.post(`/swaps/${s.id}/answer`, { accept: true }), 'Thanks. Waiting for an organiser')}>I'll take it</Btn></Acts></Panel>)}
        {[...now, ...later].map((s) => <Mine key={s.id} s={s} go={!offers.length && !swaps.data?.length && s === next} />)}
        {!all.length && !swaps.data?.length && <Panel><Big>Say when you're free and what you're good at. Organisers will ask you.</Big><Acts><Btn go href="/me/profile">Set my hours</Btn></Acts></Panel>}
      </Stack>
      <Stack>
        <Panel title="You"><Rows><Row title="Your avatar" detail="Hair, clothes and a silly hat if you like" end={<TextLink href="/me/avatar">Dress up</TextLink>} /><Row title="Free times and skills" detail="What organisers see when they need someone" end={<TextLink href="/me/profile">Edit</TextLink>} /><Row title="Tickets" detail="Your QR for the door" end={<TextLink href="/me/tickets">Open</TextLink>} />
          <Row title={pass.data?.events ? `${plural(pass.data.events, 'event')}, ${pass.data.hours} hours` : 'Your record'} detail="Proof of what you've done, for your CV" end={<TextLink href="/me/passport">Open</TextLink>} /></Rows></Panel>
      </Stack>
    </Screen>
  );
}

/** An offer you can answer with buttons, or by flicking the card: right for yes, left for no. */
function Offer({ s, go }: { s: Shift; go: boolean }) {
  const { act, error, busy } = useAct();
  const answer = (accept: boolean) => act(() => api.post(`/shifts/${s.id}/answer`, { accept }), accept ? "You're on it" : 'No problem. They will ask someone else');
  return <Swipe answer={answer}><Panel title={s.task.title}>
    <Big>{when(s.starts_at)} to {timeFull(s.ends_at)}, {s.event.name}.</Big>{s.task.description && <P>{s.task.description}</P>}
    <Why items={[['ok', 'Fits your free time and nothing else you said yes to'], ...(s.offer_expires_at ? [['time', `Answer by ${timeFull(s.offer_expires_at)}, then they ask someone else`] as ['time', string]] : [])]} />
    <Oops>{error}</Oops><Acts><Btn small busy={busy} onClick={() => answer(false)}>Can't do it</Btn><Btn go={go} busy={busy} onClick={() => answer(true)}>I'll do it</Btn></Acts></Panel></Swipe>;
}

function Mine({ s, go }: { s: Shift; go: boolean }) {
  const { act, error, busy } = useAct();
  const [why, setWhy] = useState('');
  const here = s.status === 'active';
  const [mark, word] = status('task', s.task.status);
  const job = (to: string, said: string, reason = '') => act(() => api.post(`/events/${s.event.id}/tasks/${s.task.id}/status`, { to, reason }), said);
  return <Panel title={<Flex>{s.task.title} <Tag is={mark}>{word}</Tag></Flex>}>
    <Big>{when(s.starts_at)} to {timeFull(s.ends_at)}.</Big><P><NameLink href={`/events/${s.event.id}`}>{s.event.name}</NameLink>{s.task.team && `, ${s.task.team} team`}. {s.task.description}</P>
    {here && <Small>You checked in {away(s.checked_in_at!)}.</Small>}<TextLink href={`/events/${s.event.id}/chat`}>Crew chat</TextLink><Oops>{error}</Oops>
    {!here ? <Acts><Btn go={go} busy={busy} onClick={() => act(() => api.post(`/shifts/${s.id}/check-in`), "They can see you're here")}>I'm here</Btn></Acts>
      : <Acts>{s.task.status === 'in_progress' ? <Btn go={go} busy={busy} onClick={() => job('completed', 'Done. Nice work')}>It's done</Btn> : ['accepted', 'blocked', 'reopened'].includes(s.task.status) && <Btn go={go} busy={busy} onClick={() => job('in_progress', 'Under way')}>Start the job</Btn>}</Acts>}
    {here && s.task.status === 'in_progress' && <More label="I'm stuck"><Field label="What's stopping you?" value={why} set={setWhy} maxLength={300} /><Acts><Btn disabled={!why.trim()} onClick={() => job('blocked', 'The organisers know', why)}>Tell them</Btn></Acts></More>}
    {!here && <More label="I need a swap"><Field label="Why?" value={why} set={setWhy} maxLength={300} /><PeopleSearch label="Who could take it?" action="Ask" pick={(p) => act(() => api.post(`/shifts/${s.id}/swap`, { to_user_id: p.id, reason: why }), () => toast(`Asked ${first(p.name)}. It's still yours until they and an organiser agree`))} /></More>}
    <ShiftNotes eventId={s.event.id} taskId={s.task.id} />
  </Panel>;
}

function ShiftNotes({ eventId, taskId }: { eventId: number; taskId: number }) {
  const read = useApi<ShiftNote[]>(`/events/${eventId}/tasks/${taskId}/notes`);
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const { act, error, busy } = useAct();
  const list = read.data ?? [];
  const openCount = list.filter((n) => !n.resolved).length;
  return (
    <More label={openCount ? `Handover notes (${openCount})` : 'Handover notes'}>
      {list.length ? (
        <Rows>
          {list.map((n) => (
            <Row
              key={n.id}
              title={<Flex>{n.text} {n.urgent && !n.resolved && <Tag is="bad">Urgent</Tag>}{n.resolved && <Tag is="ok">Sorted</Tag>}</Flex>}
              detail={`${n.by} · ${away(n.created_at)}`}
              end={!n.resolved ? <TextBtn onClick={() => act(() => api.post(`/events/${eventId}/tasks/${taskId}/notes/${n.id}/resolve`), 'Marked sorted')}>Sorted</TextBtn> : null}
            />
          ))}
        </Rows>
      ) : <None>No handover notes yet. Leave one for the next shift.</None>}
      <Form submit={() => { if (!text.trim()) return; act(() => api.post(`/events/${eventId}/tasks/${taskId}/notes`, { text: text.trim(), urgent }), () => { setText(''); setUrgent(false); }); }}>
        <Field label="Leave a note for the next shift" value={text} set={setText} maxLength={300} placeholder="e.g. Mic 2 battery is low, spares are in the green box" />
        <Switch on={urgent} set={setUrgent}>Mark as urgent</Switch>
        <Oops>{error}</Oops>
        <Acts><Submit busy={busy}>Pin note</Submit></Acts>
      </Form>
    </More>
  );
}
