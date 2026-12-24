'use client';
import { away, type Campus, first, when } from '@cleo/shared';
import { ClubList } from '../parts/club-list';
import { JudgeTour } from '../parts/judge-tour';
import { Poster, Rail } from '@/components/fun';
import { Crowd, Screen } from '@/components/screen';
import { Acts, Big, Br, Btn, NameLink, None, Nums, Panel, Row, Rows, Stack, TextLink } from '@/components/ui';
import { useApi, useLiveEvent, useMe } from '@/lib/data';

/** Home, the same for everyone: what's waiting for you, where to go, what's on, every club and the news. */
export default function CampusHome() {
  const me = useMe();
  const read = useApi<Campus>('/campus');
  const mine = useLiveEvent();
  const c = read.data;
  const on = c?.events.filter((e) => e.status === 'live') ?? [];
  const leads = me.data?.clubs.some((x) => x.role !== 'member');
  const faces = [...(c?.clubs ?? [])].sort((a, b) => Number(!!b.my_role) - Number(!!a.my_role)).filter((x) => x.president);
  return (
    <Screen title={me.data ? `Hi, ${first(me.data.name)}` : ''} needs={[me, read]}
      scene={<Crowd people={faces.map((x) => ({ id: x.president!.id, name: x.name, note: first(x.president!.name) }))} />}>
      {c && <>
        <JudgeTour event={on[0]} />
        {(mine || !!c.todo.length) && <Stack>
          {mine && <Panel title="Your event is on now"><Big>{mine.name}</Big><Acts>{mine.my_role === 'crew' && <Btn small href="/me">My shift</Btn>}<Btn go href={`/events/${mine.id}`}>Open event</Btn></Acts></Panel>}
          {!!c.todo.length && <Panel title="Waiting for you"><Rows>{c.todo.map((t, i) => <Row key={i} title={t.title} detail={`${t.detail}${t.at ? `, ${when(t.at)}` : ''}`} end={<TextLink href={t.link}>{t.action}</TextLink>} />)}</Rows></Panel>}
        </Stack>}
        <Panel title="What do you want to do?"><Rows>
          <Row title={<NameLink href="/events">Find an event</NameLink>} detail={on.length ? `${on.length} on right now` : c.events.length ? `Next: ${c.events[0].name}` : 'Nothing planned yet'} end={<TextLink href="/events">Events</TextLink>} />
          <Row title={<NameLink href="/clubs">Join a club</NameLink>} detail={`${c.clubs.filter((x) => x.recruiting).length} taking new people`} end={<TextLink href="/clubs">Clubs</TextLink>} />
          <Row title={<NameLink href="/me/tickets">Show my ticket</NameLink>} detail="Your QR for the door" end={<TextLink href="/me/tickets">Tickets</TextLink>} />
          {me.data?.campus_role === 'student' ? <Row title={<NameLink href="/me">Help out at an event</NameLink>} detail="Shifts you've been asked to do" end={<TextLink href="/me">Shifts</TextLink>} /> : <Row title={<NameLink href="/approvals">Approve events</NameLink>} detail="Plans and permissions waiting for you" end={<TextLink href="/approvals">Approvals</TextLink>} />}
          <Row title={<NameLink href="/search">Look something up</NameLink>} detail="Clubs, events and speakers" end={<TextLink href="/search">Search</TextLink>} />
          {leads && <Row title={<NameLink href="/events/new">Plan an event</NameLink>} detail="Describe it in a sentence and get a first plan" end={<TextLink href="/events/new">Plan</TextLink>} />}
        </Rows></Panel>
        {!!c.events.length && <Rail label="What's on">{c.events.slice(0, 8).map((e) => <Poster key={e.id} e={{ ...e, colour: e.club.colour }} href={`/events/${e.id}`} />)}</Rail>}
        <Stack>
          <Panel title="Every club"><ClubList clubs={c.clubs} /><Acts><Btn href="/clubs/new">Start a club</Btn></Acts></Panel>
        </Stack>
        <Stack>
          <Panel title="News from the clubs">{c.news.length ? <Rows>{c.news.map((n) => <Row key={n.id} title={n.title} detail={<>{n.body}<Br /><NameLink href={`/clubs/${n.club.id}`}>{n.club.name}</NameLink>, {away(n.created_at)}</>} end={n.is_public && <TextLink href={`/n/${n.id}`}>Share</TextLink>} />)}</Rows> : <None>No news yet.</None>}</Panel>
          <Panel title="Campus in numbers"><Nums items={[[c.clubs.length, c.clubs.length === 1 ? 'club' : 'clubs'], [c.people, 'people in clubs'], [c.events.length, 'events ahead'], [c.clubs.filter((x) => x.recruiting).length, 'taking people']]} /></Panel>
        </Stack>
      </>}
    </Screen>
  );
}
