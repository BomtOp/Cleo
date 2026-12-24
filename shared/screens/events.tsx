'use client';
import { away, type EventOut } from '@cleo/shared';
import { Deck } from '../parts/deck';
import { Poster, Wall } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, None, P, Panel, Stack } from '@/components/ui';
import { useApi, useMe } from '@/lib/data';

export default function Events() {
  const events = useApi<EventOut[]>('/events');
  const me = useMe();
  const all = events.data ?? [];
  const soon = all.filter((e) => !['closed', 'cancelled'].includes(e.status)).sort((a, b) => Number(b.status === 'live') - Number(a.status === 'live'));
  const past = all.filter((e) => e.status === 'closed').reverse();
  const leads = me.data?.clubs.some((c) => ['president', 'lead'].includes(c.role));
  const wall = (list: EventOut[]) => <Wall>{list.map((e) => <Poster key={e.id} e={{ ...e, colour: e.club.colour }} href={`/events/${e.id}`} />)}</Wall>;
  return (
    <Screen title="Events" needs={[events, me]}
      empty={!all.length && { title: 'Nothing on yet', say: leads ? 'Plan the first event and it shows up here.' : "When a club's event is approved, you'll find it here.", action: leads ? <Btn go href="/events/new">Plan an event</Btn> : <Btn go href="/clubs">Look at the clubs</Btn> }}>
      <Stack><Deck events={soon} /><Panel title="Your calendar"><P>Events, shifts, deadlines and college dates in one place.</P><Acts><Btn href="/calendar">Open the calendar</Btn></Acts></Panel>{leads && <Panel title="Got an idea?"><Acts><Btn href="/events/new">Plan an event</Btn></Acts></Panel>}</Stack>
      <Stack>
        <Panel title="Coming up">{soon.length ? wall(soon) : <None>Nothing coming up. {past[0] && `The last one was ${away(past[0].starts_at)}.`}</None>}</Panel>
        {!!past.length && <Panel title="Looking back">{wall(past)}</Panel>}
      </Stack>
    </Screen>
  );
}
