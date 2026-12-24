'use client';
import { away, type Permission, when } from '@cleo/shared';
import { useState } from 'react';
import { Letters } from '../parts/letters';
import { PeopleSearch } from '../parts/people-search';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Form, fromLocal, Group, Meter, More, None, Nums, Oops, Panel, Pick, Picks, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn, TextLink, toLocal } from '@/components/ui';
import { api, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Board = { can_manage: boolean; rows: Permission[] };
const late = (p: Permission) => p.status === 'waiting' && !!p.needed_by && +new Date(p.needed_by) < Date.now();

/** Who has a yes, who is waiting, and who was turned down. Everyone on the team sees the same board. */
export default function Permissions() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Board>(`/events/${id}/permissions`, 8000);
  useLive(id);
  const [who, setWho] = useState('');
  const all = read.data?.rows ?? [];
  const rows = who ? all.filter((r) => r.holder === who) : all;
  const pile = (s: Permission['status']) => rows.filter((r) => r.status === s);
  const [got, wait, no] = [pile('granted'), pile('waiting'), pile('denied')];
  const holders = [...new Set(all.map((r) => r.holder))].sort();
  return (
    <Screen title={no.length ? `${no.length} turned down` : wait.length ? `Waiting on ${wait.length}` : 'All clear'} event={event.data} needs={[event, read]} wide>
      <Stack>
        <Letters id={id} crew={event.data?.my_role === 'crew'} />
        <Panel title="Quick yes or no"><Nums items={[[got.length, 'got it'], [wait.length, 'waiting'], [no.length, 'turned down']]} /><Meter part={got.length} of={rows.length} label={`${got.length} of ${rows.length} granted`} />
          {holders.length > 1 && <Field label="Show" value={who} set={setWho} options={[['', 'Everyone'], ...holders.map((h): [string, string] => [h, h])]} />}</Panel>
        {!!no.length && <Panel title="Turned down"><Rows>{no.map((p, i) => <Line key={p.id ?? `n${i}`} p={p} />)}</Rows></Panel>}
        <Panel title="Waiting">{wait.length ? <Rows>{wait.map((p, i) => <Line key={p.id ?? `w${i}`} p={p} />)}</Rows> : <None>Nobody is waiting on an answer.</None>}</Panel>
      </Stack>
      <Stack>
        <Panel title="Got it">{got.length ? <Rows>{got.map((p, i) => <Line key={p.id ?? `g${i}`} p={p} />)}</Rows> : <None>No permissions yet.</None>}</Panel>
        {event.data && !['closed', 'cancelled'].includes(event.data.status) && <Ask id={id} />}
      </Stack>
    </Screen>
  );
}

function Line({ p }: { p: Permission }) {
  const [text, setText] = useState('');
  const { act, error, busy } = useAct();
  const mark = p.status === 'granted' ? <Tag is="ok">Got it</Tag> : p.status === 'denied' ? <Tag is="bad">Turned down</Tag> : late(p) ? <Tag is="bad">Late</Tag> : <Tag is="time">Waiting</Tag>;
  const line = p.status === 'waiting' ? `${p.holder} asked ${p.decider}, ${away(p.at)}${p.needed_by ? `. Needed by ${when(p.needed_by)}` : ''}` : `For ${p.holder}. ${p.decider} said ${p.status === 'granted' ? 'yes' : 'no'}, ${away(p.at)}`;
  const outside = p.can_decide && p.outside;
  return <Row title={p.title} detail={line} end={mark}>
    {!!p.detail && <Small>{p.detail}</Small>}
    {!!p.reason && <Small>{`“${p.reason}”`}</Small>}
    {!!p.written_by && <Small>{`Written down by ${p.written_by}.`}</Small>}
    {!!p.link && <TextLink href={p.link}>Open it</TextLink>}
    {p.can_decide && <More label={outside ? `What did ${p.decider} say?` : 'Answer this'}><Field label="Reason (needed for a no)" value={text} set={setText} maxLength={300} />
      <Acts><Btn small busy={busy} disabled={!text.trim()} onClick={() => act(() => api.post(`/permissions/${p.id}/decide`, { yes: false, reason: text }), 'The team has been told')}>{outside ? 'They said no' : 'Say no'}</Btn><Btn small busy={busy} onClick={() => act(() => api.post(`/permissions/${p.id}/decide`, { yes: true, reason: text }), 'The team has been told')}>{outside ? 'They said yes' : 'Say yes'}</Btn></Acts></More>}
    {p.status === 'waiting' && p.can_edit && <Acts>{!p.outside && <Btn small busy={busy} onClick={() => act(() => api.post(`/permissions/${p.id}/nudge`), `${p.decider} has been reminded`)}>Remind them</Btn>}<Btn small busy={busy} onClick={() => act(() => api.del(`/permissions/${p.id}`), 'Taken back')}>Take it back</Btn></Acts>}
    {p.status === 'denied' && p.can_edit && <More label="Ask again"><Field label="What have you changed?" area value={text} set={setText} maxLength={500} /><Acts><Btn small busy={busy} disabled={text.trim().length < 3} onClick={() => act(() => api.post(`/permissions/${p.id}/again`, { detail: text }), 'Asked again')}>Ask again</Btn></Acts></More>}
    <Oops>{error}</Oops></Row>;
}

function Ask({ id }: { id: number }) {
  const start = { title: '', holder: '', detail: '', decider: '', due: toLocal(new Date(Date.now() + 2 * 864e5)) };
  const [f, setF] = useState(start);
  const [on, setOn] = useState(true);
  const [dated, setDated] = useState(false);
  const [person, setPerson] = useState<{ id: number; name: string } | null>(null);
  const { act, error, busy } = useAct();
  return <Panel title="Ask for something"><Form submit={() => { act(() => api.post(`/events/${id}/permissions`, { title: f.title, holder: f.holder, detail: f.detail, needed_by: dated ? fromLocal(f.due) : null, ...(on ? { decider_id: person?.id ?? null } : { decider: f.decider }) }), on ? `${person?.name} has been asked` : "It's on the board").then((r) => { if (r) { setF(start); setPerson(null); } }); }}>
    <Field label="What do you need?" value={f.title} set={(title) => setF({ ...f, title })} required minLength={3} maxLength={100} placeholder="Loudspeakers after 9 PM" />
    <Field label="Who is it for?" value={f.holder} set={(holder) => setF({ ...f, holder })} required minLength={2} maxLength={80} placeholder="Stage team" />
    <Picks><Pick on={on} onClick={() => setOn(true)}>Someone on Cleo</Pick><Pick on={!on} onClick={() => setOn(false)}>Someone else</Pick></Picks>
    {on ? person ? <Rows><Row title={person.name} detail="They get a message and answer in Cleo" end={<TextBtn onClick={() => setPerson(null)}>Change</TextBtn>} /></Rows> : <PeopleSearch label="Who decides?" action="Ask them" pick={setPerson} />
      : <Group><Field label="Who decides?" value={f.decider} set={(decider) => setF({ ...f, decider })} maxLength={80} placeholder="Fire station officer" /><Small>You write down what they said, and your name stays next to it.</Small></Group>}
    <Field label="Anything they should know (optional)" area value={f.detail} set={(detail) => setF({ ...f, detail })} maxLength={500} />
    <Switch on={dated} set={setDated}>There's a deadline</Switch>{dated && <Field label="Needed by" type="datetime-local" value={f.due} set={(due) => setF({ ...f, due })} />}
    <Oops>{error}</Oops><Acts><Submit busy={busy} disabled={on ? !person : f.decider.trim().length < 2}>{`Ask${on && person ? ` ${person.name.split(' ')[0]}` : ''}`}</Submit></Acts></Form></Panel>;
}
