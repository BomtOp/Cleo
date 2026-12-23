'use client';
import { type Album, away, guestTabs, plural } from '@cleo/shared';
import { useState } from 'react';
import { BigSnap, PickPhoto, Preview, Snaps, Wide } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Good, Links, Oops, Panel, Small, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

/** One album for everyone who was there. */
export default function AlbumPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Album>(`/events/${id}/album`, 20000);
  const [data, setData] = useState('');
  const [caption, setCaption] = useState('');
  const [chosen, setChosen] = useState<number | null>(null);
  const { act, error, busy, clear } = useAct();
  const a = read.data;
  const at = a?.photos.findIndex((p) => p.id === chosen) ?? -1;
  const p = a?.photos[at];
  const guest = event.data?.my_role === 'guest';
  const mark = (kind: 'love' | 'report', on: boolean, said?: string) => act(() => api.post(`/photos/${p!.id}/mark`, { kind, on }), said);
  const drop = () => { setData(''); setCaption(''); clear(); };
  return (
    <Screen wide title={a?.photos.length ? plural(a.photos.length, 'photo') : 'The album'} event={event.data} needs={[event, read]} tabs={guest ? guestTabs(id) : undefined}>
      {a && <>
        <Wide>
          {p && <Panel title={p.caption || `By ${p.by}`}>
            <BigSnap p={p} />
            <Small>{`${p.by}, ${away(p.created_at)}. ${plural(p.loves, 'heart')}.`}</Small>
            {p.hidden && <Tag is="bad">Hidden from everyone but organisers</Tag>}
            {!!p.reports && <Tag is="bad">{plural(p.reports, 'report')}</Tag>}
            <Oops>{error}</Oops>
            <Acts><Btn small disabled={at <= 0} onClick={() => setChosen(a.photos[at - 1].id)}>Back</Btn><Btn go={!p.loved} busy={busy} onClick={() => mark('love', !p.loved)}>{p.loved ? '♥ Loved' : '♥ Love it'}</Btn><Btn small disabled={at >= a.photos.length - 1} onClick={() => setChosen(a.photos[at + 1].id)}>Next</Btn></Acts>
            <Links><TextBtn onClick={() => setChosen(null)}>Close</TextBtn>
              {(p.mine || a.can_manage) && <TextBtn onClick={() => act(() => api.del(`/photos/${p.id}`), () => setChosen(null))}>Delete it</TextBtn>}
              {a.can_manage && (p.hidden || p.reports) ? <TextBtn onClick={() => act(() => api.post(`/photos/${p.id}/hidden?on=false`), 'Everyone can see it')}>It's fine, keep it</TextBtn> : null}
              {a.can_manage && !p.hidden && <TextBtn onClick={() => act(() => api.post(`/photos/${p.id}/hidden?on=true`), 'Hidden')}>Hide it</TextBtn>}
              {!p.mine && !a.can_manage && (p.reported ? null : <TextBtn onClick={() => mark('report', true, 'Thanks. An organiser will look at it')}>Report it</TextBtn>)}</Links>
          </Panel>}
          <Panel title={data ? 'Add this one?' : 'Were you there? Show us'}>
            {data ? <><Preview data={data} alt="The photo you picked" /><Field label="Say something about it (optional)" value={caption} set={setCaption} maxLength={140} /><Oops>{error}</Oops>
              <Acts><Btn small onClick={drop}>Not this one</Btn><Btn go={!p} busy={busy} onClick={() => act((key) => api.post(`/events/${id}/album`, { data, caption }, key), drop)}>Add to the album</Btn></Acts></>
              : a.can_add ? <><Big>Everyone at the event can see what you add. Only post people who are happy to be in it.</Big><Acts><PickPhoto go={!p} pick={(d) => { clear(); setData(d); }}>Add a photo</PickPhoto></Acts></>
              : <><Big>Get a seat and you can add your own photos too.</Big><Acts><Btn go={!p} href={`/events/${id}`}>Get a seat</Btn></Acts></>}
          </Panel>
          <Panel title="Through everyone's eyes">{a.photos.length ? <Snaps list={a.photos} open={setChosen} /> : <Good>Nothing here yet. The first photo is yours to take.</Good>}</Panel>
        </Wide>
      </>}
    </Screen>
  );
}
