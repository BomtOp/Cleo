'use client';
import { away, type EventOut } from '@cleo/shared';
import { EventRow } from '../parts/event-row';
import { Screen } from '@/components/screen';
import { Acts, Btn, None, Panel, Rows } from '@/components/ui';
import { useApi, useMe } from '@/lib/data';

export default function Events() {
  const events = useApi<EventOut[]>('/events');
  const me = useMe();
  const all = events.data ?? [];
  const soon = all.filter((e) => !['closed', 'cancelled'].includes(e.status));
  const past = all.filter((e) => ['closed', 'cancelled'].includes(e.status)).reverse();
  const leads = me.data?.clubs.some((c) => ['president', 'lead'].includes(c.role));
  const live = soon.filter((e) => e.status === 'live').length;
  return (
    <Screen title={live ? `${live} on right now` : "What's on"} needs={[events, me]}
      empty={!all.length && { title: 'Nothing on yet', say: leads ? 'Plan the first event and it shows up here.' : "When a club's event is approved, you'll find it here.", action: leads ? <Btn go href="/events/new">Plan an event</Btn> : <Btn go href="/clubs">Look at the clubs</Btn> }}>
      <Panel title="Coming up">{soon.length ? <Rows>{soon.map((e) => <EventRow key={e.id} e={e} />)}</Rows> : <None>Nothing coming up. {past[0] && `The last one was ${away(past[0].starts_at)}.`}</None>}
        {leads && <Acts><Btn go href="/events/new">Plan an event</Btn></Acts>}</Panel>
      {!!past.length && <Panel title="Looking back"><Rows>{past.map((e) => <EventRow key={e.id} e={e} />)}</Rows></Panel>}
    </Screen>
  );
}
