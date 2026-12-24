'use client';
import { GUESTS, plural, status, when } from '@cleo/shared';
import { useState } from 'react';
import { Itinerary, Stages, type Stop } from '../parts/my-guests';
import { PeopleSearch } from '../parts/people-search';
import { Portrait } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, fromLocal, H2, Links, More, NameLink, None, Nums, Oops, Pair, Panel, Rows, Row, Small, Stack, Submit, Tag, TextBtn, toLocal, Why } from '@/components/ui';
import { api, download, share, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Guest = { id: number; name: string; kind: string; designation: string; organisation: string; photo: string; answer: string; invited_at: string | null; answered_at: string | null; email: string; phone: string; party: number; food: string; needs: string; protocol: string;
  stay: string; stay_from: string | null; stay_to: string | null; arrives_at: string | null; arrives_by: string; pickup: string; leaves_at: string | null; leaves_by: string; kit_given: boolean; escort: { id: number; name: string } | null; stage: string; stage_at: string | null; link: string; missing: string[]; itinerary: Stop[] };
type Board = { guests: Guest[]; counts: Record<'yes' | 'invited' | 'no' | 'not_asked' | 'here' | 'party', number> };

/** Every guest from the invitation to the ride home. Only the people who look after them can open this. */
export default function Hospitality() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Board>(`/events/${id}/hospitality`, 20000);
  useLive(id);
  const [show, setShow] = useState('');
  const { act, error, busy } = useAct();
  const d = read.data;
  const gaps = d?.guests.filter((g) => g.answer !== 'no' && g.missing.length).length ?? 0;
  const list = d?.guests.filter((g) => !show || (show === 'gaps' ? g.missing.length : show === 'here' ? g.stage === 'here' : g.answer === show)) ?? [];
  return <Screen wide title={gaps ? `${plural(gaps, 'guest')} ${gaps === 1 ? 'needs' : 'need'} something` : 'Guests'} event={event.data} needs={[event, read]}
    empty={!!d && !d.guests.length && { title: 'No guests yet', say: 'Add your chief guest, speakers and judges first. They show up here to be invited and looked after.', action: <Btn go href={`/events/${id}/speakers`}>Add a guest</Btn> }}>{d && <>
    <Stack>
      <Panel title="At a glance"><Nums items={[[d.counts.yes, 'coming'], [d.counts.invited, 'not answered'], [d.counts.here, 'here now'], [d.counts.party, 'people to feed']]} />
        {d.guests.length > 2 && <Field label="Show" value={show} set={setShow} options={[['', 'Everyone'], ['gaps', 'Something missing'], ['not_asked', 'Not invited yet'], ['invited', 'No answer yet'], ['yes', 'Coming'], ['here', 'Here now'], ['no', "Can't come"]]} />}
        <Oops>{error}</Oops><Acts><Btn small href={`/events/${id}/speakers`}>Add a guest</Btn><Btn small busy={busy} onClick={() => act(() => download('guest-plan', id))}>Print the day sheet</Btn></Acts>{!list.length && <None>None like that.</None>}</Panel>
      {list.filter((_, i) => i % 2 === 1).map((g) => <One key={g.id} g={g} id={id} />)}
    </Stack>
    <Stack>{list.filter((_, i) => i % 2 === 0).map((g) => <One key={g.id} g={g} id={id} />)}</Stack></>}</Screen>;
}

function One({ g, id }: { g: Guest; id: number }) {
  const { act, error, busy } = useAct();
  const [is, word] = g.answer === 'no' ? (['bad', "Can't come"] as const) : status('other', g.answer);
  const invite = () => act(() => api.post<{ link: string }>(`/guests/${g.id}/invited`), (r) => share(r.link, 'Link copied. Send it to them yourself'));
  return <Panel title={g.name}>
    <Portrait photo={g.photo} name={g.name} id={g.id} /><Tag is={is}>{word}</Tag><Small>{[GUESTS[g.kind], g.designation, g.organisation].filter(Boolean).join(', ')}</Small>
    {g.answer === 'yes' && !!g.missing.length && <Why items={g.missing.map((m) => ['time', m])} />}
    {g.answer === 'yes' && <><Rows><Row title={g.party > 1 ? `${plural(g.party, 'person', 'people')}` : 'Coming alone'} detail={[g.food && `Food: ${g.food}`, g.needs && `Needs: ${g.needs}`].filter(Boolean).join('. ') || 'Nothing special asked for'} />
      <Row title={g.escort ? <NameLink href={`/people/${g.escort.id}`}>{g.escort.name}</NameLink> : 'Nobody is meeting them'} detail={g.pickup ? `Meets them at ${g.pickup}` : 'No meeting place yet'} />{!!g.protocol && <Row title="Protocol" detail={g.protocol} />}</Rows>
      <Itinerary list={g.itinerary} /><Stages id={g.id} stage={g.stage} kit={g.kit_given} /></>}
    <Oops>{error}</Oops>
    {g.answer === 'not_asked' && <><Big>Not invited yet.</Big><Acts><Btn busy={busy} onClick={() => act(() => download('invitation', g.id))}>Letter</Btn><Btn busy={busy} onClick={invite}>Get their link</Btn></Acts><Small>They answer on their own page, no account needed. Cleo doesn't send it for you.</Small></>}
    {g.answer === 'invited' && <Small>{`Invited ${g.invited_at ? when(g.invited_at) : ''}. No answer yet.`}</Small>}
    {g.answer !== 'not_asked' && <Links><TextBtn onClick={() => share(g.link, 'Link copied')}>Their page</TextBtn><TextBtn onClick={() => act(() => download('invitation', g.id))}>Letter</TextBtn></Links>}
    <More label="Change the plan"><Plan key={g.id} g={g} /></More>
    <More label={g.escort ? 'Someone else meets them' : 'Pick who meets them'}><PeopleSearch label="Who?" action="Ask them" pick={(p) => act(() => api.patch(`/guests/${g.id}`, { escort_id: p.id }), `${p.name} has been told`)} />{g.escort && <TextBtn onClick={() => act(() => api.patch(`/guests/${g.id}`, { escort_id: null }), 'Taken off')}>Nobody for now</TextBtn>}</More>
  </Panel>;
}

const TIMES = ['arrives_at', 'leaves_at', 'stay_from', 'stay_to'] as const;
function Plan({ g }: { g: Guest }) {
  const at = (v: string | null) => (v ? toLocal(new Date(v)) : '');
  const [f, setF] = useState({ answer: g.answer, email: g.email, phone: g.phone, party: String(g.party), food: g.food, needs: g.needs, protocol: g.protocol, arrives_at: at(g.arrives_at), arrives_by: g.arrives_by, pickup: g.pickup, leaves_at: at(g.leaves_at), leaves_by: g.leaves_by, stay: g.stay, stay_from: at(g.stay_from), stay_to: at(g.stay_to) });
  const { act, error, busy } = useAct();
  const put = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const save = () => act(() => api.patch(`/guests/${g.id}`, { ...f, party: Number(f.party) || 1, answer: f.answer === g.answer ? undefined : f.answer, ...Object.fromEntries(TIMES.map((k) => [k, f[k] ? fromLocal(f[k]) : null])) }), 'Saved');
  return <Form submit={save}>
    <Pair><Field label="Phone" value={f.phone} set={put('phone')} type="tel" maxLength={20} /><Field label="Email" value={f.email} set={put('email')} type="email" maxLength={120} /></Pair>
    <Pair><Field label="Their answer" value={f.answer} set={put('answer')} options={[['not_asked', 'Not invited yet'], ['invited', 'No answer yet'], ['yes', 'Coming'], ['no', "Can't come"]]} /><Field label="How many people?" value={f.party} set={put('party')} inputMode="numeric" /></Pair>
    <Pair><Field label="Food" value={f.food} set={put('food')} maxLength={120} /><Field label="Anything they need" value={f.needs} set={put('needs')} maxLength={300} /></Pair><Field label="Protocol for the team" value={f.protocol} set={put('protocol')} maxLength={300} placeholder="Who receives them, where they sit" />
    <H2>Getting here</H2><Pair><Field label="Arrives" type="datetime-local" value={f.arrives_at} set={put('arrives_at')} /><Field label="How" value={f.arrives_by} set={put('arrives_by')} maxLength={120} /></Pair><Field label="Meet them at" value={f.pickup} set={put('pickup')} maxLength={160} />
    <H2>Staying</H2><Field label="Where" value={f.stay} set={put('stay')} maxLength={120} /><Pair><Field label="From" type="datetime-local" value={f.stay_from} set={put('stay_from')} /><Field label="To" type="datetime-local" value={f.stay_to} set={put('stay_to')} /></Pair>
    <H2>Going home</H2><Pair><Field label="Leaves" type="datetime-local" value={f.leaves_at} set={put('leaves_at')} /><Field label="How" value={f.leaves_by} set={put('leaves_by')} maxLength={120} /></Pair>
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Save</Submit></Acts></Form>;
}
