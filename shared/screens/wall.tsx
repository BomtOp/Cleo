'use client';
import { date, type Pic, plural, timeFull } from '@cleo/shared';
import { Fragment, useState } from 'react';
import { BigSnap, Snaps, Wide } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, More, Panel, Row, Rows, Small, TextBtn, Time } from '@/components/ui';
import { useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Wall = { starts_at: string; count: number; best: Pic[]; chapters: { key: string; name: string; photos: Pic[]; all: number }[]; programme: { title: string; at: string }[]; photographers: string[] };

/** The event told in photos, from getting ready to the closing. */
export default function MemoryWall() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Wall>(`/events/${id}/wall`);
  const [open, setOpen] = useState<number | null>(null);
  const w = read.data;
  const all = [...(w?.best ?? []), ...(w?.chapters.flatMap((c) => c.photos) ?? [])];
  const p = all.find((x) => x.id === open);
  const big = (list: Pic[]) => p && list.some((x) => x.id === open) && <><BigSnap key={p.id} p={p} /><Small>{`${p.caption ? `${p.caption}. ` : ''}By ${p.by}.`}</Small><TextBtn onClick={() => setOpen(null)}>Close</TextBtn></>;
  return <Screen wide title={w ? `${date(w.starts_at)}, in ${plural(w.count, 'photo')}` : 'Memory wall'} event={event.data} needs={[event, read]}
    empty={!!w && !w.count && { title: 'No memories yet', say: 'Photos people add to the album turn into the story of the day here.', action: <Btn go href={`/events/${id}/album`}>Add the first photo</Btn> }}>{w && <Wide>
      {!!w.best.length && <Panel title="The best of it">{big(w.best)}<Snaps list={w.best} open={setOpen} /></Panel>}
      {w.chapters.map((c, i) => <Fragment key={c.key}>
        <Panel title={c.name}>{!w.best.some((x) => x.id === open) && big(c.photos)}<Snaps list={c.photos} open={setOpen} />{c.all > c.photos.length && <Small>{`${c.all - c.photos.length} more in the album.`}</Small>}</Panel>
        {!i && !!w.programme.length && <Panel title="How the day ran"><More label={plural(w.programme.length, 'thing')}><Rows>{w.programme.map((x, n) => <Row key={n} lead={<Time>{timeFull(x.at)}</Time>} title={x.title} />)}</Rows></More></Panel>}
      </Fragment>)}
      <Panel title="Seen by"><Small>{w.photographers.join(', ')}</Small><Acts><Btn go href={`/events/${id}/album`}>Add your own</Btn></Acts></Panel>
    </Wide>}</Screen>;
}
