'use client';
import { status, timeFull, date, when } from '@cleo/shared';
import { useState } from 'react';
import { AUTHORITY, Files, type Paper } from '../parts/letters';
import { PeopleSearch } from '../parts/people-search';
import { PickFile } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, fromLocal, H2, More, None, Oops, P, Panel, Row, Rows, Small, Stack, Switch, Tag, TextBtn, toLocal } from '@/components/ui';
import { api, download, useAct, useApi, useEvent } from '@/lib/data';
import { useGo, useId } from '@/lib/route';

type Step = { id: number; status: string; version: number; remarks: string; by: string | null; at: string; title: string; body: string };
type One = Paper & { body: string; event: { id: number; name: string }; can_attach: boolean; steps: Step[] };
const SAY: Record<string, string> = { draft: "Nobody has seen this yet. Read it, change what you like, then send it.", submitted: "It's with them. Its words are fixed until they answer.", under_review: "They're reading it.", approved: 'Approved. Keep the signed copy here so nobody has to look for it.', rejected: 'It was turned down. Change it and send it again, or leave it.', revision: 'They want something changed. Fix it and send it again.' };

export default function Letter() {
  const id = useId();
  const read = useApi<One>(`/papers/${id}`, 15000);
  const p = read.data;
  const event = useEvent(p?.event.id);
  const { act, error, busy } = useAct();
  const go = useGo();
  const [is, word] = status('paper', p?.status ?? 'draft');
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  return <Screen title={p?.title ?? 'Letter'} event={event.data} needs={[read]} scene={null} wide>{p && <>
    <Stack>
      <Panel title={word}><Big>{SAY[p.status]}</Big>{!!p.remarks && <P>“{p.remarks}”</P>}
        <Rows><Row title="To" detail={p.addressed_to} end={<Tag is={p.late ? 'bad' : is}>{p.late ? 'Late' : word}</Tag>} />
          {p.needed_by && <Row title="Needed by" detail={when(p.needed_by)} />}{p.submitted_at && <Row title="Sent" detail={when(p.submitted_at)} />}{p.decided_at && <Row title="Answered" detail={when(p.decided_at)} />}
          <Row title="Responsible" detail={p.owner?.name ?? 'Nobody'} /></Rows>
        <Oops>{error}</Oops><Acts><Btn small busy={busy} onClick={() => act(() => download('letter', p.id))}>Save as PDF</Btn>
          {p.can_edit && <Btn go busy={busy} onClick={() => act(() => api.post(`/papers/${p.id}/send`), p.decider ? `Sent to ${p.decider.name}` : 'Marked as sent. Hand over the printed letter')}>{p.status === 'draft' ? 'Send it' : 'Send it again'}</Btn>}</Acts>
        {p.can_edit && !p.decider && <Small>Nobody on Cleo is set to answer this, so print it and write down what they say.</Small>}</Panel>
      {p.can_decide && <Answer key={p.status} p={p} />}
      {p.can_edit ? <Words key={`${p.id}-${p.version}-${p.status}`} p={p} /> : <Panel title="The letter">{p.body.split('\n\n').map((t, i) => <P key={i}>{t}</P>)}</Panel>}
    </Stack>
    <Stack>
      <Panel title="Files"><Files list={p.files} edit={p.can_attach} />{p.can_attach && <Attach id={p.id} />}</Panel>
      <Panel title="How it got here"><Rows>{[...p.steps].reverse().map((s) => <Row key={s.id} title={`${status('paper', s.status)[1]}${s.version > 1 ? `, version ${s.version}` : ''}`} detail={`${date(s.at)}, ${timeFull(s.at)}${s.by ? `, ${s.by}` : ''}`}>{!!s.remarks && <Small>“{s.remarks}”</Small>}{s.status === 'submitted' && <More label="What was sent"><H2>{s.title}</H2>{s.body.split('\n\n').map((t, i) => <P key={i}>{t}</P>)}</More>}</Row>)}</Rows></Panel>
      {manage && !p.submitted_at && <Panel title="Not needed?"><None>It was never sent, so it can go.</None><Acts><Btn busy={busy} onClick={() => act(() => api.del(`/papers/${p.id}`), () => go.replace(`/events/${p.event.id}/permissions`))}>Throw it away</Btn></Acts></Panel>}
    </Stack></>}</Screen>;
}

function Attach({ id }: { id: number }) {
  const [signed, setSigned] = useState(false);
  const { act, error, busy } = useAct();
  return <><Switch on={signed} set={setSigned}>This is the signed copy</Switch><Oops>{error}</Oops><Acts><PickFile busy={busy} pick={(data, name) => act((key) => api.post(`/papers/${id}/files`, { data, name, kind: signed ? 'signed' : 'support' }, key), 'Added')}>Add a file</PickFile></Acts><Small>PDF, JPEG or PNG, up to 5 MB. Only organisers, faculty and whoever answers can open them.</Small></>;
}

function Answer({ p }: { p: One }) {
  const [text, setText] = useState('');
  const { act, error, busy } = useAct();
  const send = (to: string, said: string) => act(() => api.post(`/papers/${p.id}/decide`, { to, remarks: text }), said);
  const mine = !!p.decider;
  return <Panel title={mine ? 'Your answer' : 'What did they say?'}><Field label="Remarks (needed for a no or a change)" area value={text} set={setText} maxLength={1000} /><Oops>{error}</Oops>
    <Acts><Btn small busy={busy} disabled={!text.trim()} onClick={() => send('rejected', 'Turned down. They know why')}>{mine ? 'Turn down' : 'They said no'}</Btn><Btn small busy={busy} disabled={!text.trim()} onClick={() => send('revision', 'Sent back for changes')}>{mine ? 'Ask for changes' : 'They want changes'}</Btn></Acts>
    <Acts><Btn go busy={busy} onClick={() => send('approved', 'Approved. The team has been told')}>{mine ? 'Approve it' : 'They approved it'}</Btn></Acts>
    {p.status === 'submitted' && <TextBtn onClick={() => send('under_review', "They'll see that it's being read")}>{mine ? "I'm still reading" : "They're reading it"}</TextBtn>}</Panel>;
}

function Words({ p }: { p: One }) {
  const [f, setF] = useState({ authority: p.authority, addressed_to: p.addressed_to, title: p.title, body: p.body, due: p.needed_by ? toLocal(p.needed_by) : '' });
  const [who, setWho] = useState(p.decider);
  const { act, error, busy } = useAct();
  const ok = f.title.trim().length > 2 && f.body.trim().length > 9 && f.addressed_to.trim().length > 1;
  return <Panel title="The letter">
    <Field label="Kind of office" value={f.authority} set={(authority) => setF({ ...f, authority })} options={AUTHORITY} /><Field label="Addressed to" value={f.addressed_to} set={(addressed_to) => setF({ ...f, addressed_to })} maxLength={120} />
    <Field label="Subject" value={f.title} set={(title) => setF({ ...f, title })} maxLength={160} /><Field label="Letter" area value={f.body} set={(body) => setF({ ...f, body })} maxLength={6000} hint="Leave an empty line between paragraphs. The letterhead, date and signature lines are added for you." />
    <Field label="Needed by (optional)" type="datetime-local" value={f.due} set={(due) => setF({ ...f, due })} />
    <H2>Who answers it?</H2>{who ? <Rows><Row title={who.name} detail="Gets a message and answers in Cleo" end={<TextBtn onClick={() => setWho(null)}>Change</TextBtn>} /></Rows> : <PeopleSearch label="Someone on Cleo (or leave empty and print it)" action="Choose" pick={setWho} />}
    <Oops>{error}</Oops><Acts><Btn busy={busy} disabled={!ok} onClick={() => act(() => api.put(`/papers/${p.id}`, { kind: p.kind, authority: f.authority, addressed_to: f.addressed_to, title: f.title, body: f.body, needed_by: f.due ? fromLocal(f.due) : null, owner_id: p.owner?.id ?? null, decider_id: who?.id ?? null }), 'Saved')}>Save changes</Btn></Acts></Panel>;
}
