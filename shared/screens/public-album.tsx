'use client';
import { date, type Pic } from '@cleo/shared';
import { useState } from 'react';
import { BigSnap, Snaps, Wide } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Panel, Small, TextBtn } from '@/components/ui';
import { useApi } from '@/lib/data';
import { useParam } from '@/lib/route';

type Open = { name: string; note: string; event: { name: string; slug: string; starts_at: string; club: string }; photos: Pic[] };

/** Where an album's QR code leads. No account needed. */
export default function PublicAlbum() {
  const read = useApi<Open>(`/public/albums/${encodeURIComponent(useParam('code'))}`);
  const [open, setOpen] = useState<number | null>(null);
  const a = read.data;
  const p = a?.photos.find((x) => x.id === open);
  return <Screen bare wide height={0} title={a?.name ?? ''} needs={[read]}>{a && <Wide>
    {p && <Panel title={p.caption || `By ${p.by}`}><BigSnap key={p.id} p={p} /><Small>{`By ${p.by}`}</Small><TextBtn onClick={() => setOpen(null)}>Close</TextBtn></Panel>}
    <Panel title={a.event.name}><Big>{a.note || `${date(a.event.starts_at)}, by ${a.event.club}.`}</Big>{a.photos.length ? <Snaps list={a.photos} open={setOpen} /> : <Small>No photos here yet. Look again after the event.</Small>}<Acts><Btn go href={`/e/${a.event.slug}`}>About the event</Btn></Acts></Panel>
  </Wide>}</Screen>;
}
