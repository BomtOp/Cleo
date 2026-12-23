'use client';
import { GUESTS, plural, type RunItem, type Speaker, timeFull } from '@cleo/shared';
import { useState } from 'react';
import { SpeakerCard } from '../parts/speakers';
import { PickPhoto } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Chips, Field, Form, More, Oops, Pair, Panel, Small, Stack, Submit, Switch, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

export default function Speakers() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Speaker[]>(`/events/${id}/speakers`);
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const run = useApi<RunItem[]>(manage && `/events/${id}/schedule`);
  const list = read.data ?? [];
  const half = Math.ceil(list.length / 2);
  const card = (s: Speaker) => <SpeakerCard key={s.id} s={s}>{manage && <Manage s={s} id={id} run={run.data ?? []} />}</SpeakerCard>;
  return (
    <Screen title={list.length ? `Meet ${plural(list.length, 'guest')}` : 'Guests and speakers'} event={event.data} needs={[event, read]} height={0}
      empty={!list.length && !manage && { title: 'No names yet', say: "The organisers haven't announced anyone. Look again closer to the day.", action: <Btn go href={`/events/${id}`}>Back to the event</Btn> }}>
      <Stack>{list.slice(0, half).map(card)}</Stack>
      <Stack>
        {list.slice(half).map(card)}
        <Panel title="Live Q&A & polls"><Small>Ask a speaker a question, upvote others, or vote in live session polls.</Small><Acts><Btn go href={`/events/${id}/qa`}>Open Live Q&A</Btn></Acts></Panel>
        {manage && <Panel title="Add someone"><Editor id={id} run={run.data ?? []} /></Panel>}
      </Stack>
    </Screen>
  );
}

function Manage({ s, id, run }: { s: Speaker; id: number; run: RunItem[] }) {
  const { act, error, busy } = useAct();
  return <>
    {!!s.links.length && <Switch on={s.checked} set={(on) => act(() => api.post(`/speakers/${s.id}/checked?on=${on}`), on ? 'Guests see that you checked' : 'Taken off')} note="Open each link first. Your name goes on the record.">I've checked these links are really theirs</Switch>}
    <More label="Change this profile"><Acts><PickPhoto busy={busy} pick={(data) => act(() => api.put(`/speakers/${s.id}/photo`, { data }), 'Photo added')}>{s.photo ? 'Change the photo' : 'Add a photo'}</PickPhoto></Acts><Small>Use a photo they've agreed to.</Small>
      <Editor key={JSON.stringify(s)} id={id} s={s} run={run} /><TextBtn onClick={() => act(() => api.del(`/speakers/${s.id}`), `${s.name} is off the list`)}>Take them off the list</TextBtn></More><Oops>{error}</Oops></>;
}

function Editor({ id, s, run }: { id: number; s?: Speaker; run: RunItem[] }) {
  const start = { kind: s?.kind ?? 'speaker', name: s?.name ?? '', designation: s?.designation ?? '', organisation: s?.organisation ?? '', bio: s?.bio ?? '', part: s?.part ?? '', links: s?.links.join('\n') ?? '', session_ids: s?.sessions.map((x) => x.id) ?? [] };
  const [f, setF] = useState(start);
  const { act, error, busy } = useAct();
  const label = (r: RunItem) => `${timeFull(r.starts_at)} ${r.title}`;
  const send = () => { const body = { ...f, links: f.links.split(/\s+/).filter(Boolean) }; return s ? act(() => api.put(`/speakers/${s.id}`, body), 'Saved') : act(() => api.post(`/events/${id}/speakers`, body), `${f.name} is on the list`).then((r) => r && setF(start)); };
  return <Form submit={() => { send(); }}>
    <Field label="They're a" value={f.kind} set={(kind) => setF({ ...f, kind: kind as Speaker['kind'] })} options={Object.entries(GUESTS)} />
    <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} />
    <Pair><Field label="Job title" value={f.designation} set={(designation) => setF({ ...f, designation })} maxLength={80} /><Field label="Where they work" value={f.organisation} set={(organisation) => setF({ ...f, organisation })} maxLength={80} /></Pair>
    <Field label="What they're doing here" value={f.part} set={(part) => setF({ ...f, part })} maxLength={200} placeholder="Opens the fest and judges the finals" />
    <Field label="About them" area value={f.bio} set={(bio) => setF({ ...f, bio })} maxLength={800} />
    <Field label="Links, one on each line" area value={f.links} set={(links) => setF({ ...f, links })} hint="LinkedIn or their own site, starting with https://" />
    {!!run.length && <><Small>Their part of the programme</Small><Chips list={run.map(label)} on={run.filter((r) => f.session_ids.includes(r.id)).map(label)} flip={(t) => { const r = run.find((x) => label(x) === t)!; setF({ ...f, session_ids: f.session_ids.includes(r.id) ? f.session_ids.filter((x) => x !== r.id) : [...f.session_ids, r.id] }); }} /></>}
    <Oops>{error}</Oops><Acts><Submit go={!s} busy={busy}>{s ? 'Save' : 'Add them'}</Submit></Acts></Form>;
}
