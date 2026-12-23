'use client';
import { away, type News } from '@cleo/shared';
import { Elsewhere, ShareNews } from '../parts/share';
import { Poster } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, P, Panel, Small, Stack } from '@/components/ui';
import { useApi, useMe } from '@/lib/data';
import { useParam, useQuery } from '@/lib/route';

/** One announcement with a page of its own, open to anyone with the link. */
export default function NewsPage() {
  const id = useParam('id');
  const read = useApi<News>(`/public/news/${id}`);
  const me = useMe();
  const by = useQuery('by');
  const n = read.data;
  const event = n?.event && (me.data ? `/events/${n.event.id}` : `/e/${n.event.slug}`) + (by ? `?by=${encodeURIComponent(by)}` : '');
  return (
    <Screen title={n?.title ?? ''} needs={[read]} height={0} bare={!me.data}>
      {n && <>
        <Stack><Panel><Big>{n.body || n.title}</Big><Small>{`${n.club.name}, ${away(n.created_at)}`}</Small>{event && <Acts><Btn go href={event}>Get a seat</Btn></Acts>}</Panel>
          <ShareNews n={n} signedIn={!!me.data} /></Stack>
        <Stack>{n.event && <Poster e={n.event} href={event!} big />}<Panel title={n.club.name}><P>See what else they do.</P><Elsewhere handles={n.club.handles} />{me.data && <Acts><Btn href={`/clubs/${n.club.id}`}>Their page</Btn></Acts>}</Panel></Stack>
      </>}
    </Screen>
  );
}
