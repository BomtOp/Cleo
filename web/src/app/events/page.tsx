'use client';
import { away, date, type EventOut, plural, status, timeFull } from '@cleo/shared';
import Link from 'next/link';
import { Screen } from '@/components/screen';
import { Btn, None, Panel, Row, Rows, Tag } from '@/components/ui';
import { useApi, useMe } from '@/lib/data';

export default function Events() {
  const events = useApi<EventOut[]>('/events');
  const me = useMe();
  const all = events.data ?? [];
  const soon = all.filter((e) => !['closed', 'cancelled'].includes(e.status));
  const past = all.filter((e) => ['closed', 'cancelled'].includes(e.status)).reverse();
  const leads = me.data?.clubs.some((c) => ['president', 'lead'].includes(c.role));
  const live = soon.filter((e) => e.status === 'live').length;
  const row = (e: EventOut) => {
    const [s, w] = status('event', e.status);
    return <Row key={e.id} title={<Link href={`/events/${e.id}`}>{e.name}</Link>} detail={`${date(e.starts_at)}, ${timeFull(e.starts_at)}. ${e.club.name}, ${plural(e.going, 'person', 'people')} going${e.my_registration && e.my_registration !== 'cancelled' ? '. You have a ticket' : ''}`} end={<Tag is={s}>{w}</Tag>} />;
  };
  return (
    <Screen title={live ? `${live} on right now` : "What's on"} needs={[events, me]}
      empty={!all.length && { title: 'Nothing on yet', say: leads ? 'Plan the first event and it shows up here.' : "When a club's event is approved, you'll find it here.", action: leads ? <Btn go href="/events/new">Plan an event</Btn> : <Btn go href="/clubs">Look at the clubs</Btn> }}>
      <Panel title="Coming up">{soon.length ? <Rows>{soon.map(row)}</Rows> : <None>Nothing coming up. {past[0] && `The last one was ${away(past[0].starts_at)}.`}</None>}
        {leads && <div className="acts"><Btn go href="/events/new">Plan an event</Btn></div>}</Panel>
      {!!past.length && <Panel title="Looking back"><Rows>{past.map(row)}</Rows></Panel>}
    </Screen>
  );
}
