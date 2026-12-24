'use client';
import { date, type PosterOf, timeFull } from '@cleo/shared';
import { useState } from 'react';
import { Itinerary, type Stop } from '../parts/my-guests';
import { Screen } from '@/components/screen';
import { Acts, B, Big, Br, Btn, Field, Form, fromLocal, Good, Links, P, Pair, Panel, Small, Oops, Stack, Submit, TextBtn, TextLink, toLocal } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';
import { useParam } from '@/lib/route';

type Invite = { name: string; kind: string; part: string; answer: string; party: number; food: string; needs: string; arrives_at: string | null; arrives_by: string; pickup: string; stay: string; itinerary: Stop[]; escort: string | null; over: boolean;
  event: { slug: string; summary: string; ends_at: string; club: string; venues: string[] } & Omit<PosterOf, 'colour' | 'status'> };

/** A guest's own page. The link is their key, so there's no account to make. */
export default function InvitePage() {
  const code = useParam('code');
  const read = useApi<Invite>(`/invites/${encodeURIComponent(code)}`);
  const [again, setAgain] = useState(false);
  const { act, error, busy } = useAct();
  const i = read.data;
  const asking = !!i && !i.over && (i.answer === 'invited' || again);
  return <Screen bare height={0} title={i ? (i.over ? 'Thank you for coming by' : i.answer === 'yes' ? `See you there, ${i.name}` : i.answer === 'no' ? 'Maybe next time' : `${i.name}, you're invited`) : ''} needs={[read]}>{i && <>
    <Stack><Panel title={i.event.name}><Big>{i.event.summary}</Big><P><B>{date(i.event.starts_at)}, {timeFull(i.event.starts_at)} to {timeFull(i.event.ends_at)}</B><Br />{`By ${i.event.club}.${i.event.venues.length ? ` At ${i.event.venues.join(', ')}.` : ''}`}</P>{!!i.part && <Good>{i.part}</Good>}<TextLink href={`/e/${i.event.slug}`}>About the event</TextLink></Panel>
      {i.answer === 'yes' && <Panel title="Your plan">{!!i.escort && <Big>{`${i.escort} will meet you${i.pickup ? ` at ${i.pickup}` : ''}.`}</Big>}<Itinerary list={i.itinerary} /></Panel>}</Stack>
    {asking ? <Answer i={i} code={code} done={() => setAgain(false)} /> : !i.over && <Panel title={i.answer === 'yes' ? "You said you're coming" : "You said you can't come"}><Oops>{error}</Oops>
      {i.answer === 'yes' && <Small>{[`${i.party} ${i.party === 1 ? 'person' : 'people'}`, i.food, i.needs].filter(Boolean).join('. ')}</Small>}
      <Links><TextBtn onClick={() => setAgain(true)}>{i.answer === 'yes' ? 'Change my details' : 'I can come after all'}</TextBtn></Links>
      {i.answer === 'yes' && <Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/invites/${encodeURIComponent(code)}`, { coming: false }), 'They have been told')}>I can't come now</Btn></Acts>}</Panel>}</>}</Screen>;
}

function Answer({ i, code, done }: { i: Invite; code: string; done: () => void }) {
  const [f, setF] = useState({ party: String(i.party || 1), food: i.food, needs: i.needs, at: i.arrives_at ? toLocal(new Date(i.arrives_at)) : '', by: i.arrives_by });
  const { act, error, busy } = useAct();
  const send = (coming: boolean) => act(() => api.post(`/invites/${encodeURIComponent(code)}`, coming ? { coming, party: Number(f.party) || 1, food: f.food, needs: f.needs, arrives_at: f.at ? fromLocal(f.at) : null, arrives_by: f.by } : { coming }), 'Thank you. They have been told').then((r) => r && done());
  return <Form panel submit={() => { send(true); }}><Big>Will you join us?</Big>
    <Pair><Field label="How many of you?" value={f.party} set={(party) => setF({ ...f, party })} inputMode="numeric" /><Field label="Food" value={f.food} set={(food) => setF({ ...f, food })} maxLength={120} placeholder="Vegetarian, no nuts" /></Pair>
    <Pair><Field label="Arriving" type="datetime-local" value={f.at} set={(at) => setF({ ...f, at })} /><Field label="How" value={f.by} set={(by) => setF({ ...f, by })} maxLength={120} placeholder="Train, car, flight" /></Pair>
    <Field label="Anything else you need?" value={f.needs} set={(needs) => setF({ ...f, needs })} maxLength={300} /><Small>Only the people looking after you see this.</Small><Oops>{error}</Oops>
    <Acts><Btn busy={busy} onClick={() => send(false)}>I can't come</Btn><Submit go busy={busy}>Yes, I'll be there</Submit></Acts></Form>;
}
