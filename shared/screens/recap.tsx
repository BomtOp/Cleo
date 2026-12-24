'use client';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Nums, P, Panel, Small, Stack } from '@/components/ui';
import { copy, site, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type RecapData = {
  event: { id: number; name: string; slug: string; status: string };
  me: { name: string; photos_shared: number; cheers_given: number; questions_asked: number; sessions_saved: number };
  event_stats: {
    going: number; checked_in: number; photos: number;
    incidents_resolved: number | null; radio_transmissions: number | null; top_idea: string | null;
  };
};

/** Shareable comic-book Event Recap ("Wrapped") card. */
export default function EventRecap() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<RecapData>(`/events/${id}/recap`);
  const d = read.data;

  const shareSummary = () => {
    if (!d) return;
    const text = [
      `🎉 My ${d.event.name} Recap on Cleo`,
      `• ${d.me.cheers_given} live cheers given`,
      `• ${d.me.photos_shared} album photos shared`,
      `• ${d.me.questions_asked} speaker questions asked`,
      `• ${d.me.sessions_saved} sessions starred`,
      `Check out the event: ${site()}/e/${d.event.slug}`,
    ].join('\n');
    copy(text, 'Recap copied to clipboard');
  };

  return (
    <Screen title="Event Recap" event={event.data} needs={[event, read]}>
      <Stack>
        <Panel title={`Your ${d?.event.name ?? 'event'} wrapped`}>
          <Big>{d?.me.name}, here is your highlight reel.</Big>
          {d && (
            <Nums items={[
              [d.me.cheers_given, 'Live cheers'],
              [d.me.photos_shared, 'Photos shared'],
              [d.me.questions_asked, 'Q&A asked'],
              [d.me.sessions_saved, 'Sessions saved'],
            ]} />
          )}
          <Acts>
            <Btn go onClick={shareSummary}>Copy recap card</Btn>
            <Btn small href={`/events/${id}/album`}>Open album</Btn>
          </Acts>
        </Panel>
      </Stack>

      <Stack>
        <Panel title="Campus snapshot">
          {d && (
            <Nums items={[
              [d.event_stats.going, 'Going'],
              [d.event_stats.checked_in, 'Checked in'],
              [d.event_stats.photos, 'Album photos'],
              ...(d.event_stats.incidents_resolved !== null ? [[d.event_stats.incidents_resolved, 'Incidents fixed'] as [number, string]] : []),
              ...(d.event_stats.radio_transmissions !== null ? [[d.event_stats.radio_transmissions, 'Radio calls/clips'] as [number, string]] : []),
            ]} />
          )}
          {d?.event_stats.top_idea && <P>Community idea highlight: “{d.event_stats.top_idea}”</P>}
          <Small>Every number comes straight from live event records.</Small>
        </Panel>
      </Stack>
    </Screen>
  );
}
