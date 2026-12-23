'use client';
import { away, type Campus, first, when } from '@cleo/shared';
import { ClubList } from '../parts/club-list';
import { Poster, Rail } from '@/components/fun';
import { Crowd, Screen } from '@/components/screen';
import { Acts, Big, Br, Btn, NameLink, None, Nums, Panel, Row, Rows, Stack, TextLink } from '@/components/ui';
import { useApi, useLiveEvent, useMe } from '@/lib/data';

/** Home when no event needs you: every club, what's on, the news, and anything waiting for you. The same for everyone. */
export default function CampusHome() {
  const me = useMe();
  const read = useApi<Campus>('/campus');
  const mine = useLiveEvent();
  const c = read.data;
  const on = c?.events.filter((e) => e.status === 'live') ?? [];
  const leads = me.data?.clubs.some((x) => x.role !== 'member');
  const faces = [...(c?.clubs ?? [])].sort((a, b) => Number(!!b.my_role) - Number(!!a.my_role)).filter((x) => x.president);
  return (
    <Screen title={on.length ? `${on.length} on right now` : c?.events.length ? `Next: ${c.events[0].name}` : 'A quiet week'} needs={[me, read]}
      scene={<Crowd people={faces.map((x) => ({ id: x.president!.id, name: x.name, note: first(x.president!.name) }))} />}>
      {c && <>
        {!!c.events.length && <Rail label="What's on">{c.events.slice(0, 8).map((e) => <Poster key={e.id} e={{ ...e, colour: e.club.colour }} href={`/events/${e.id}`} />)}</Rail>}
        <Stack>
          {mine && <Panel title={mine.name}><Big>It's running now, and you're on the team.</Big><Acts><Btn go href={`/events/${mine.id}`}>Go to the event</Btn></Acts></Panel>}
          {!!c.todo.length && <Panel title="Waiting for you"><Rows>{c.todo.map((t, i) => <Row key={i} title={t.title} detail={`${t.detail}${t.at ? `, ${when(t.at)}` : ''}`} end={<TextLink href={t.link}>{t.action}</TextLink>} />)}</Rows></Panel>}
          <Panel title="Every club"><ClubList clubs={c.clubs} /><Acts><Btn href="/clubs/new">Start a club</Btn></Acts></Panel>
        </Stack>
        <Stack>
          <Panel title={c.events.length ? 'Fancy one of those?' : "What's on"}>{c.events.length ? <Big>Flick through them all and grab a seat.</Big> : <None>Nothing planned yet. New events show up here once they're approved.</None>}
            <Acts>{leads && <Btn small href="/events/new">Plan one</Btn>}<Btn go={!mine} href="/events">See what's on</Btn></Acts></Panel>
          <Panel title="News from the clubs">{c.news.length ? <Rows>{c.news.map((n) => <Row key={n.id} title={n.title} detail={<>{n.body}<Br /><NameLink href={`/clubs/${n.club.id}`}>{n.club.name}</NameLink>, {away(n.created_at)}</>} end={n.is_public && <TextLink href={`/n/${n.id}`}>Share</TextLink>} />)}</Rows> : <None>No news yet.</None>}</Panel>
          <Panel title="Campus in numbers"><Nums items={[[c.clubs.length, c.clubs.length === 1 ? 'club' : 'clubs'], [c.people, 'people in clubs'], [c.events.length, 'events ahead'], [c.clubs.filter((x) => x.recruiting).length, 'taking people']]} /></Panel>
        </Stack>
      </>}
    </Screen>
  );
}
