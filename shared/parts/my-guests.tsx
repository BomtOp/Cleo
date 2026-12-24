'use client';
import { plural, when } from '@cleo/shared';
import { Acts, Btn, NameLink, None, Oops, Panel, Row, Rows, Small, Tag, TextBtn, Time } from '@/components/ui';
import { api, openOut, useAct, useApi } from '@/lib/data';

export type Stop = { at: string; what: string; detail: string };
type Mine = { id: number; name: string; designation: string; organisation: string; event: { id: number; name: string }; phone: string; party: number; food: string; needs: string; protocol: string; pickup: string; arrives_by: string; stay: string; kit_given: boolean; stage: string; itinerary: Stop[] };

export const Itinerary = ({ list }: { list: Stop[] }) => (list.length ? <Rows>{list.map((s, i) => <Row key={i} later={+new Date(s.at) < Date.now()} lead={<Time>{when(s.at)}</Time>} title={s.what} detail={s.detail} />)}</Rows> : <None>No times yet.</None>);

const NEXT: Record<string, [string, string, string]> = { expected: ['picked_up', "They're with me", 'Everyone can see they are on the way'], picked_up: ['here', 'They have arrived', 'The team knows they are here'], here: ['left', 'They have left', 'Thank you for looking after them'] };
const NOW: Record<string, string> = { expected: 'Expected', picked_up: 'On the way', here: 'Here', left: 'Gone home' };
/** Where a guest is, moved on with one tap by whoever is with them. */
export function Stages({ id, stage, kit, go }: { id: number; stage: string; kit: boolean; go?: boolean }) {
  const { act, error, busy } = useAct();
  const next = NEXT[stage];
  return <><Tag is={stage === 'expected' ? 'time' : 'ok'}>{NOW[stage] ?? stage}</Tag><Oops>{error}</Oops>{!kit && stage !== 'left' && <TextBtn onClick={() => act(() => api.post(`/guests/${id}/kit`), 'Ticked')}>I gave them the welcome kit</TextBtn>}<Acts>{next && <Btn go={go} busy={busy} onClick={() => act(() => api.post(`/guests/${id}/stage`, { stage: next[0] }), next[2])}>{next[1]}</Btn>}</Acts></>;
}

/** The guests this person is meeting. */
export function MyGuests() {
  const list = useApi<Mine[]>('/me/guests', 30000).data ?? [];
  return <>{list.map((g) => <Panel key={g.id} title={`You're with ${g.name}`}>
    <Small>{[g.designation, g.organisation].filter(Boolean).join(', ')}</Small>
    <Rows><Row title={g.pickup ? `Meet at ${g.pickup}` : 'Ask where to meet them'} detail={g.arrives_by} /><Row title={g.party > 1 ? plural(g.party, 'person', 'people') : 'Coming alone'} detail={[g.food && `Food: ${g.food}`, g.needs && `Needs: ${g.needs}`, g.protocol].filter(Boolean).join('. ')} /></Rows>
    <Itinerary list={g.itinerary} />{!!g.phone && <TextBtn onClick={() => openOut(`tel:${g.phone.replace(/\s/g, '')}`)}>{`Call ${g.phone}`}</TextBtn>}<NameLink href={`/events/${g.event.id}`}>{g.event.name}</NameLink>
    <Stages id={g.id} stage={g.stage} kit={g.kit_given} /></Panel>)}</>;
}
