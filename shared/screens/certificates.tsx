'use client';
import { CERTS, date, plural } from '@cleo/shared';
import { useState } from 'react';
import { PeopleSearch } from '../parts/people-search';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Good, Links, More, None, Oops, Panel, Row, Rows, Small, Stack, Switch, Tag, TextBtn, TextLink } from '@/components/ui';
import { api, download, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Ready = { user_id: number; name: string; kind: string; detail: string; hours: number };
type Given = Ready & { id: number; code: string; issued_at: string; cancelled_at: string | null; cancelled_why: string };
type Certs = { over: boolean; can_manage: boolean; ready: Ready[]; given: Given[] };
const KINDS = ['volunteer', 'committee', 'taking_part'];

/** Certificates come from what Cleo recorded, so nobody types a list of names. */
export default function Certificates() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Certs>(`/events/${id}/certificates`);
  const [f, setF] = useState({ kind: '', find: '' });
  const [many, setMany] = useState(20);
  const d = read.data;
  const first = KINDS.find((k) => d?.ready.some((r) => r.kind === k));
  const list = d?.given.filter((g) => (!f.kind || g.kind === f.kind) && `${g.name} ${g.code}`.toLowerCase().includes(f.find.trim().toLowerCase())) ?? [];
  return <Screen title={d?.over && d.ready.length ? `${plural(d.ready.length, 'person', 'people')} earned one` : 'Certificates'} event={event.data} needs={[event, read]}>{d && <>
    <Stack>
      {!d.over && <Panel><Big>Certificates open when the event is over. They come from who turned up and who did what.</Big></Panel>}
      {d.over && !d.ready.length && <Panel><Good>{d.given.length ? 'Everyone who earned one has it.' : 'Nobody has earned one yet.'}</Good></Panel>}
      {d.over && KINDS.map((k) => { const who = d.ready.filter((r) => r.kind === k); return !!who.length && <Give key={k} id={id} kind={k} who={who} go={k === first} can={d.can_manage} />; })}
      {d.over && d.can_manage && <Winner id={id} />}
    </Stack>
    <Panel title={`${d.given.length} given`}>
      {d.given.length > 5 && <><Field label="Kind" value={f.kind} set={(kind) => setF({ ...f, kind })} options={[['', 'All'], ...Object.entries(CERTS)]} /><Field label="Find" value={f.find} set={(find) => setF({ ...f, find })} placeholder="Name or code" /></>}
      {list.length ? <Rows>{list.slice(0, many).map((g) => <One key={g.id} g={g} can={d.can_manage} />)}</Rows> : <None>{d.given.length ? 'None like that.' : 'None given yet.'}</None>}
      {list.length > many && <Acts><Btn small onClick={() => setMany(many + 20)}>Show more</Btn></Acts>}</Panel></>}</Screen>;
}

function Give({ id, kind, who, go, can }: { id: number; kind: string; who: Ready[]; go: boolean; can: boolean }) {
  const [out, setOut] = useState<number[]>([]);
  const { act, error, busy } = useAct();
  const n = who.filter((w) => !out.includes(w.user_id)).length;
  return <Panel title={`${CERTS[kind]}, ${who.length}`}><Rows>{who.slice(0, 5).map((w) => <Row key={w.user_id} later={out.includes(w.user_id)} title={w.name} detail={[w.detail, !!w.hours && plural(w.hours, 'hour')].filter(Boolean).join(', ')} />)}</Rows>{who.length > 5 && <Small>{`And ${who.length - 5} more.`}</Small>}
    {can && <><More label="Leave someone out">{who.map((w) => <Switch key={w.user_id} on={!out.includes(w.user_id)} set={(yes) => setOut(yes ? out.filter((x) => x !== w.user_id) : [...out, w.user_id])}>{w.name}</Switch>)}</More><Oops>{error}</Oops>
      <Acts><Btn go={go} busy={busy} disabled={!n} onClick={() => act((key) => api.post(`/events/${id}/certificates`, { kind, leave_out: out }, key), `${plural(n, 'certificate')} given. Everyone has been told`)}>{`Give ${n}`}</Btn></Acts></>}</Panel>;
}

function One({ g, can }: { g: Given; can: boolean }) {
  const [why, setWhy] = useState('');
  const { act, error, busy } = useAct();
  return <Row later={!!g.cancelled_at} title={g.name} detail={`${CERTS[g.kind]}${g.detail ? `, ${g.detail}` : ''}. ${date(g.issued_at)}`} end={g.cancelled_at ? <Tag is="bad">Cancelled</Tag> : <Tag is="ok">Given</Tag>}>
    {g.cancelled_at ? <Small>{g.cancelled_why}</Small> : <Links><TextBtn onClick={() => act(() => download('certificate', g.id))}>Open it</TextBtn><TextLink href={`/verify/${g.code}`}>{g.code}</TextLink></Links>}<Oops>{error}</Oops>
    {can && !g.cancelled_at && <More label="Cancel it"><Field label="Why?" value={why} set={setWhy} maxLength={200} /><Small>Its code will say it no longer counts.</Small><Acts><Btn small busy={busy} disabled={why.trim().length < 3} onClick={() => act(() => api.post(`/certificates/${g.id}/cancel`, { why }), 'Cancelled')}>Cancel the certificate</Btn></Acts></More>}</Row>;
}

function Winner({ id }: { id: number }) {
  const [detail, setDetail] = useState('');
  const { act, error } = useAct();
  return <Panel title="Who won?"><Field label="What did they win?" value={detail} set={setDetail} maxLength={100} placeholder="First place, Robo Race" />
    {detail.trim().length > 2 ? <PeopleSearch label="Who?" action="Give it" pick={(p) => act(() => api.post(`/events/${id}/certificates/winner`, { user_id: p.id, detail }), `${p.name} has a winner's certificate`).then((r) => r && setDetail(''))} /> : <Small>Write what they won, then pick them.</Small>}<Oops>{error}</Oops></Panel>;
}
