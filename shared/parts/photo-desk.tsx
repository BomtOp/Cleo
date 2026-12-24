'use client';
import { type Album, plural } from '@cleo/shared';
import { useState } from 'react';
import { PageCode, Snaps } from '@/components/fun';
import { Acts, Btn, Field, Form, More, None, Nums, Oops, Panel, Row, Rows, Small, Submit, Switch, Tag, TextBtn, TextLink } from '@/components/ui';
import { api, download, share, useAct, useApi } from '@/lib/data';

type Desk = { uploaded: number; waiting: number; approved: number; rejected: number; videos: number; featured: number; public_ready: number; bytes: number; checked: boolean;
  missing: { key: string; name: string }[]; teams: { name: string; photos: number }[]; people: { id: number; name: string; photos: number }[] };

/** What's waiting for the media team's yes. */
export function PhotoQueue({ id, a }: { id: number; a: Album }) {
  const { act, error, busy } = useAct();
  const [on, setOn] = useState<number[]>([]);
  const queue = a.photos.filter((p) => p.state === 'waiting');
  const picked = queue.filter((p) => on.includes(p.id));
  const chosen = picked.length ? picked : queue;
  const answer = (yes: boolean) => act(() => api.post<{ changed: number }>(`/events/${id}/album/check`, { photo_ids: chosen.slice(0, 100).map((p) => p.id), yes }), (r) => { setOn([]); return `${plural(r.changed, 'photo')} ${yes ? 'approved' : 'turned down'}`; });
  if (!queue.length) return null;
  return <Panel title={`${plural(queue.length, 'photo')} to check`}><Small>Tap to pick some, or answer them all at once.</Small>
      <Snaps list={queue} on={on} open={(i) => setOn(on.includes(i) ? on.filter((x) => x !== i) : [...on, i])} /><Oops>{error}</Oops>
      <Acts><Btn small busy={busy} onClick={() => answer(false)}>{picked.length ? `Turn down ${picked.length}` : 'Turn down all'}</Btn><Btn go busy={busy} onClick={() => answer(true)}>{picked.length ? `Approve ${picked.length}` : 'Approve all'}</Btn></Acts></Panel>;
}

/** What the media team watches: what came in, and what nobody has photographed. */
export function PhotoDesk({ id, a }: { id: number; a: Album }) {
  const { data: d } = useApi<Desk>(`/events/${id}/album/desk`, 20000);
  const { act, error, busy } = useAct();
  if (!d) return null;
  return <>
    <Panel title="Photo desk">
      <Nums items={[[d.uploaded, 'added'], [d.waiting, 'waiting'], [d.approved, 'approved'], [d.videos, d.videos === 1 ? 'video' : 'videos']]} />
      <Switch on={d.checked} set={(v) => act(() => api.post(`/events/${id}/album/checking?on=${v}`), v ? 'New photos wait for a yes' : 'New photos show straight away')} note="Your own always go straight in.">New photos wait for a yes</Switch>
      {!!d.missing.length && <><Small>Nobody has photographed these yet:</Small><Rows>{d.missing.map((m) => <Row key={m.key} title={m.name} end={<Tag is="time">None yet</Tag>} />)}</Rows></>}
      <More label="Who is adding photos"><Rows>{d.teams.map((t) => <Row key={t.name} title={t.name} end={plural(t.photos, 'photo')} />)}</Rows><Rows>{d.people.map((p) => <Row key={p.id} title={<TextLink href={`/people/${p.id}`}>{p.name}</TextLink>} end={plural(p.photos, 'photo')} />)}</Rows></More>
      <Small>{`${(d.bytes / 1048576).toFixed(1)} MB used. ${plural(d.public_ready, 'photo')} can go in a public album.`}</Small>
      <Acts><Btn small busy={busy} disabled={!d.approved} onClick={() => act(() => download('photos', id))}>Download them all</Btn></Acts><Oops>{error}</Oops>
    </Panel>
    <Albums id={id} a={a} />
  </>;
}

function Albums({ id, a }: { id: number; a: Album }) {
  const { act, error } = useAct();
  return <Panel title="Albums">
    {a.albums.length ? <Rows>{a.albums.map((x) => { const inside = a.photos.filter((p) => p.album_id === x.id); return <Row key={x.id} title={x.name} detail={plural(inside.length, 'photo')} end={<Tag is={x.is_public ? 'ok' : 'time'}>{x.is_public ? 'Public' : 'Private'}</Tag>}>
      {x.is_public && <More label="Link and QR code"><PageCode path={`/albums/${x.code}`} label={x.name} /><Small>{`Anyone who scans it sees ${plural(inside.filter((p) => p.agreed && p.state === 'approved' && !p.hidden).length, 'photo')}: the approved ones whose people agreed.`}</Small><Acts><Btn small onClick={() => share(`/albums/${x.code}`, 'Link copied')}>Copy the link</Btn><Btn small href={`/albums/${x.code}`}>See it</Btn></Acts></More>}
      <More label="Change it"><AlbumForm id={id} cats={a.categories} x={x} /><TextBtn onClick={() => act(() => api.del(`/albums/${x.id}`), 'Album removed. Its photos are still here')}>Remove the album</TextBtn></More></Row>; })}</Rows> : <None>No albums yet. Photos sit together until you make one.</None>}
    <Oops>{error}</Oops><More label="Make an album"><AlbumForm id={id} cats={a.categories} /></More></Panel>;
}

function AlbumForm({ id, cats, x }: { id: number; cats: Album['categories']; x?: Album['albums'][number] }) {
  const start = { name: x?.name ?? '', category: x?.category ?? 'other', note: x?.note ?? '', is_public: x?.is_public ?? false };
  const [f, setF] = useState(start);
  const { act, error, busy } = useAct();
  return <Form submit={() => { if (x) act(() => api.put(`/albums/${x.id}`, f), 'Saved'); else act((key) => api.post(`/events/${id}/albums`, f, key), `${f.name} is ready`).then((r) => r && setF(start)); }}>
    <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={60} /><Field label="Mostly about" value={f.category} set={(category) => setF({ ...f, category })} options={Object.entries(cats)} />
    <Field label="A line about it" value={f.note} set={(note) => setF({ ...f, note })} maxLength={300} /><Switch on={f.is_public} set={(is_public) => setF({ ...f, is_public })} note="Making it private again ends the old link and QR code.">Anyone with the link can see it</Switch>
    <Oops>{error}</Oops><Acts><Submit busy={busy}>{x ? 'Save' : 'Make it'}</Submit></Acts></Form>;
}
