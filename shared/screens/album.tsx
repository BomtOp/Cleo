'use client';
import { type Album, away, plural, type Snap } from '@cleo/shared';
import { useState } from 'react';
import { PhotoDesk, PhotoQueue } from '../parts/photo-desk';
import { BigSnap, PickClip, PickPhoto, Preview, Snaps, Wide } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Good, Links, More, None, Oops, Pair, Panel, Small, Submit, Switch, Tag, TextBtn } from '@/components/ui';
import { api, download, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const PAGE = 24;

/** One album for everyone who was there, and the media team's desk beside it. */
export default function AlbumPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Album>(`/events/${id}/album`, 20000);
  const [chosen, setChosen] = useState<number | null>(null);
  const [show, setShow] = useState({ album: '', category: '', kind: '', by: '' });
  const [many, setMany] = useState(PAGE);
  const { act, error, busy } = useAct();
  const a = read.data;
  const list = a?.photos.filter((p) => (!show.album || p.album_id === Number(show.album)) && (!show.category || p.category === show.category) && (!show.by || p.by === show.by)
    && (!show.kind || (show.kind === 'best' ? p.featured : show.kind === 'videos' ? !!p.clip : show.kind === 'mine' ? p.mine : p.state === show.kind))) ?? [];
  const at = list.findIndex((p) => p.id === chosen);
  const p = list[at];
  const mark = (kind: 'love' | 'report', on: boolean, said?: string) => act(() => api.post(`/photos/${p!.id}/mark`, { kind, on }), said);
  const people = [...new Set(a?.photos.map((x) => x.by))].sort();
  const cats = a ? Object.entries(a.categories).filter(([k]) => a.photos.some((x) => x.category === k)) : [];
  const pick = (next: Partial<typeof show>) => { setShow({ ...show, ...next }); setMany(PAGE); setChosen(null); };
  const queue = a?.can_manage ? a.photos.filter((x) => x.state === 'waiting').length : 0;
  return (
    <Screen wide title={queue ? `${plural(queue, 'photo')} to check` : a?.photos.length ? plural(a.photos.length, 'photo') : 'The album'} event={event.data} needs={[event, read]}>
      {a && <>
        <Wide>
          {p && <Panel title={p.caption || `By ${p.by}`}>
            <BigSnap key={p.id} p={p} />
            <Small>{`${p.by}, ${away(p.created_at)}. ${a.categories[p.category]}. ${plural(p.loves, 'heart')}.`}</Small>
            {p.state === 'waiting' && <Tag is="time">{p.mine ? "Waiting for the media team's yes" : 'Waiting for a yes'}</Tag>}
            {p.state === 'rejected' && <Tag is="bad">Not in the album</Tag>}
            {p.featured && <Tag is="ok">One of the best</Tag>}
            {p.hidden && <Tag is="bad">Hidden from everyone but organisers</Tag>}
            {!!p.reports && <Tag is="bad">{plural(p.reports, 'report')}</Tag>}
            <Oops>{error}</Oops>
            <Acts><Btn small disabled={at <= 0} onClick={() => setChosen(list[at - 1].id)}>Back</Btn>{p.state === 'approved' && <Btn go={!p.loved && !queue} busy={busy} onClick={() => mark('love', !p.loved)}>{p.loved ? '♥ Loved' : '♥ Love it'}</Btn>}<Btn small disabled={at >= list.length - 1} onClick={() => setChosen(list[at + 1].id)}>Next</Btn></Acts>
            <Links><TextBtn onClick={() => setChosen(null)}>Close</TextBtn><TextBtn onClick={() => act(() => download('photo', p.id))}>Download it</TextBtn>
              {a.can_manage && p.state === 'approved' && <TextBtn onClick={() => act(() => api.patch(`/photos/${p.id}`, { featured: !p.featured }), p.featured ? 'Taken off' : 'It leads the memory wall and the report')}>{p.featured ? 'Stop featuring it' : 'Feature it'}</TextBtn>}
              {a.can_manage && p.state !== 'approved' && <TextBtn onClick={() => act(() => api.post(`/events/${id}/album/check`, { photo_ids: [p.id], yes: true }), 'Approved')}>Approve it</TextBtn>}
              {a.can_manage && (p.hidden || p.reports) ? <TextBtn onClick={() => act(() => api.post(`/photos/${p.id}/hidden?on=false`), 'Everyone can see it')}>It's fine, keep it</TextBtn> : null}
              {a.can_manage && !p.hidden && <TextBtn onClick={() => act(() => api.post(`/photos/${p.id}/hidden?on=true`), 'Hidden')}>Hide it</TextBtn>}
              {!p.mine && !a.can_manage && (p.reported ? null : <TextBtn onClick={() => mark('report', true, 'Thanks. An organiser will look at it')}>Report it</TextBtn>)}</Links>
            {(p.mine || a.can_manage) && <More label="Change the details"><Edit key={p.id} p={p} a={a} /><TextBtn onClick={() => act(() => api.del(`/photos/${p.id}`), () => setChosen(null))}>Delete it</TextBtn></More>}
          </Panel>}
          {a.can_manage && <PhotoQueue id={id} a={a} />}
          <Panel title="Through everyone's eyes">
            {a.photos.length > 3 && <Pair><Field label="What" value={show.category} set={(category) => pick({ category })} options={[['', 'Everything'], ...cats]} />
              <Field label="Show" value={show.kind} set={(kind) => pick({ kind })} options={[['', 'All'], ['best', 'The best'], ['videos', 'Videos'], ['mine', 'Mine'], ...(a.can_manage ? [['waiting', 'Waiting'], ['rejected', 'Turned down']] as [string, string][] : [])]} /></Pair>}
            {people.length > 1 && <Field label="Taken by" value={show.by} set={(by) => pick({ by })} options={[['', 'Anyone'], ...people.map((x): [string, string] => [x, x])]} />}
            {!!a.albums.length && <Field label="Album" value={show.album} set={(album) => pick({ album })} options={[['', 'All albums'], ...a.albums.map((x): [number, string] => [x.id, x.name])]} />}
            {list.length ? <Snaps list={list.slice(0, many)} open={setChosen} /> : a.photos.length ? <None>None like that.</None> : <Good>Nothing here yet. The first photo is yours to take.</Good>}
            <Acts>{list.length > many && <Btn small onClick={() => setMany(many + PAGE)}>Show more</Btn>}{!!show.album && !!list.length && <Btn small busy={busy} onClick={() => act(() => download('album', Number(show.album)))}>Download this album</Btn>}</Acts>
          </Panel>
          <Add id={id} a={a} go={!p && !queue} />
          {a.can_manage && <PhotoDesk id={id} a={a} />}
        </Wide>
      </>}
    </Screen>
  );
}

function Add({ id, a, go }: { id: number; a: Album; go: boolean }) {
  const blank = { data: '', clip: '', caption: '', category: 'other', album: '', credit: '', agreed: false };
  const [f, setF] = useState(blank);
  const { act, error, busy, clear } = useAct();
  const has = f.data || f.clip;
  if (!a.can_add) return <Panel title="Were you there? Show us"><Big>Get a seat and you can add your own photos too.</Big><Acts><Btn go={go} href={`/events/${id}`}>Get a seat</Btn></Acts></Panel>;
  if (!has) return <Panel title="Were you there? Show us"><Big>Everyone at the event can see what you add. Only post people who are happy to be in it.</Big>
    {a.checked && !a.can_manage && <Small>The media team looks at each one first.</Small>}
    <Acts><PickClip pick={(clip, data) => { clear(); setF({ ...blank, clip, data }); }}>Add a video</PickClip><PickPhoto go={go} pick={(data) => { clear(); setF({ ...blank, data }); }}>Add a photo</PickPhoto></Acts><Small>Videos can be about half a minute long.</Small></Panel>;
  const send = () => act((key) => api.post<{ state: string }>(`/events/${id}/album`, { data: f.data, clip: f.clip || null, caption: f.caption, category: f.category, album_id: Number(f.album) || null, credit: f.credit, agreed: f.agreed }, key),
    (r) => { setF({ ...blank, category: f.category, album: f.album }); return r.state === 'waiting' ? 'Sent. It shows once the media team says yes' : "It's in"; });
  return <Panel title={f.clip ? 'Add this video?' : 'Add this one?'}>
    {f.data ? <Preview data={f.data} alt="What you picked" /> : <Good>Your video is ready to send.</Good>}
    <Field label="Say something about it (optional)" value={f.caption} set={(caption) => setF({ ...f, caption })} maxLength={140} />
    <Pair><Field label="What's it of?" value={f.category} set={(category) => setF({ ...f, category })} options={Object.entries(a.categories)} /><Field label="Who took it?" value={f.credit} set={(credit) => setF({ ...f, credit })} maxLength={80} placeholder="You" /></Pair>
    {!!a.albums.length && <Field label="Album" value={f.album} set={(album) => setF({ ...f, album })} options={[['', 'No album yet'], ...a.albums.map((x): [number, string] => [x.id, x.name])]} />}
    <Switch on={f.agreed} set={(agreed) => setF({ ...f, agreed })} note="Without this it stays inside Cleo.">Everyone in it agreed it can be public</Switch><Oops>{error}</Oops>
    <Acts><Btn small onClick={() => { setF(blank); clear(); }}>Not this one</Btn><Btn go={go} busy={busy} onClick={send}>Add to the album</Btn></Acts></Panel>;
}

function Edit({ p, a }: { p: Snap; a: Album }) {
  const [f, setF] = useState({ caption: p.caption, credit: p.by === p.added_by ? '' : p.by, category: p.category, album: String(p.album_id ?? ''), agreed: p.agreed });
  const { act, error, busy } = useAct();
  const { album, ...rest } = f;
  return <Form submit={() => { act(() => api.patch(`/photos/${p.id}`, a.can_manage ? { ...rest, album_id: Number(album) || null } : rest), 'Saved'); }}>
    <Field label="Caption" value={f.caption} set={(caption) => setF({ ...f, caption })} maxLength={140} /><Pair><Field label="What's it of?" value={f.category} set={(category) => setF({ ...f, category })} options={Object.entries(a.categories)} /><Field label="Who took it?" value={f.credit} set={(credit) => setF({ ...f, credit })} maxLength={80} placeholder={p.added_by} /></Pair>
    {a.can_manage && !!a.albums.length && <Field label="Album" value={f.album} set={(x) => setF({ ...f, album: x })} options={[['', 'No album'], ...a.albums.map((x): [number, string] => [x.id, x.name])]} />}
    <Switch on={f.agreed} set={(agreed) => setF({ ...f, agreed })}>Everyone in it agreed it can be public</Switch><Oops>{error}</Oops><Acts><Submit busy={busy}>Save</Submit></Acts></Form>;
}
