'use client';
import { type ClubRow, status } from '@cleo/shared';
import { useState } from 'react';
import { ClubScreen } from '@/components/club-screen';
import { Acts, Btn, Field, None, Oops, Panel, Pick, Picks, Row, Rows, Switch, Tag, TextBtn, Why } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Collabs = { requests: { id: number; from: string; to: string; kind: string; message: string; status: string; incoming: boolean; event: string | null }[]; ideas: { club_id: number; name: string; reasons: string[] }[] };
type Contact = { id: number; kind: string; name: string; reach: string; shared: boolean; mine: boolean; notes: string; club: string };
const KIND: Record<string, string> = { cohost: 'Run it together', volunteers: 'Lend us people', resource: 'Lend us kit' };

export default function Network() {
  const id = useId();
  const club = useClub(id);
  const read = useApi<Collabs>(`/clubs/${id}/collabs`);
  const contacts = useApi<Contact[]>(`/clubs/${id}/contacts`);
  const [to, setTo] = useState('');
  const { act, error, busy } = useAct();
  const asks = read.data?.requests.filter((r) => r.incoming && r.status === 'open') ?? [];
  const rest = read.data?.requests.filter((r) => !asks.includes(r)) ?? [];
  return (
    <ClubScreen club={club.data} title={asks.length ? `${asks[0].from} is asking` : 'Work with others'} needs={[club, read, contacts]}>
      <div className="stack">
        {asks.map((r, i) => <Panel key={r.id} title={`${r.from}: ${KIND[r.kind].toLowerCase()}`}><p className="big">{r.message}</p>{r.event && <p>For {r.event}. {r.kind === 'cohost' ? 'Saying yes lets your leads edit its plan.' : r.kind === 'volunteers' ? 'Saying yes means their organisers can ask your members for shifts.' : ''}</p>}<Oops>{error}</Oops>
          <Acts><Btn small aria-busy={busy} onClick={() => act(() => api.post(`/clubs/${id}/collabs/${r.id}/answer?accept=false`), 'They have been told')}>No</Btn><Btn go={!i} aria-busy={busy} onClick={() => act(() => api.post(`/clubs/${id}/collabs/${r.id}/answer?accept=true`), "You're working together")}>Yes</Btn></Acts></Panel>)}
        {!!read.data?.ideas.length && <Panel title="Worth asking"><Rows>{read.data.ideas.map((x) => <Row key={x.club_id} title={x.name} end={<TextBtn onClick={() => setTo(String(x.club_id))}>Ask them</TextBtn>}><Why items={x.reasons.map((r) => ['ok', r])} /></Row>)}</Rows></Panel>}
        <Panel title="Asked before">{rest.length ? <Rows>{rest.map((r) => { const [s, w] = status('other', r.status); return <Row key={r.id} title={r.incoming ? `From ${r.from}` : `To ${r.to}`} detail={`${KIND[r.kind]}${r.event ? ` for ${r.event}` : ''}. ${r.message}`} end={<Tag is={s}>{r.status === 'open' ? 'No answer yet' : w}</Tag>} />; })}</Rows> : <None>You haven't asked anyone yet.</None>}</Panel>
      </div>
      <div className="stack">
        <Ask key={to} id={id} to={to} events={club.data?.events.filter((e) => !['closed', 'cancelled'].includes(e.status)) ?? []} go={!asks.length} />
        <Panel title="Vendors and sponsors">{contacts.data?.length ? <Rows>{contacts.data.map((c) => <Row key={c.id} title={c.name} detail={`${c.kind === 'vendor' ? 'Vendor' : 'Sponsor'}. ${c.reach}${c.mine ? (c.notes ? `. ${c.notes}` : '') : `. Shared by ${c.club}`}`}>{c.mine && <Switch on={c.shared} set={(v) => act(() => api.post(`/clubs/${id}/contacts/${c.id}/share?shared=${v}`), v ? 'Other clubs can see them now' : 'Only your club can see them')} note="Your private notes are never shared">Share with other clubs</Switch>}</Row>)}</Rows> : <None>Nobody listed yet.</None>}</Panel>
        <AddContact id={id} />
      </div>
    </ClubScreen>
  );
}

function Ask({ id, to, events, go }: { id: number; to: string; events: { id: number; name: string }[]; go: boolean }) {
  const clubs = useApi<ClubRow[]>('/clubs');
  const [f, setF] = useState({ to, kind: 'volunteers', event: String(events[0]?.id ?? ''), message: '' });
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${id}/collabs`, { to_club_id: Number(f.to), kind: f.kind, event_id: Number(f.event) || null, message: f.message }, key), 'Sent').then((r) => r && setF({ ...f, message: '' })); }}>
    <h2>Ask a club</h2><Picks>{Object.entries(KIND).map(([k, t]) => <Pick key={k} on={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{t}</Pick>)}</Picks>
    <Field label="Which club?" value={f.to} set={(v) => setF({ ...f, to: v })} required options={[['', 'Pick a club'], ...(clubs.data ?? []).filter((c) => c.id !== id).map((c): [number, string] => [c.id, c.name])]} />
    <Field label="For which event?" value={f.event} set={(event) => setF({ ...f, event })} options={[...(f.kind === 'resource' ? [['', 'No event'] as [string, string]] : []), ...events.map((e): [number, string] => [e.id, e.name])]} />
    <Field label="What do you need?" area value={f.message} set={(message) => setF({ ...f, message })} required minLength={5} maxLength={500} placeholder="Two people who know sound, Friday evening" />
    <Oops>{error}</Oops><Acts><button className={`btn ${go ? 'go' : ''}`} aria-busy={busy}>Send it</button></Acts></form>;
}
function AddContact({ id }: { id: number }) {
  const blank = { kind: 'vendor', name: '', reach: '', notes: '' };
  const [f, setF] = useState(blank);
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${id}/contacts`, f, key), 'Saved').then((r) => r && setF(blank)); }}><h2>Add a contact</h2>
    <div className="pair"><Field label="Kind" value={f.kind} set={(kind) => setF({ ...f, kind })} options={[['vendor', 'Vendor'], ['sponsor', 'Sponsor']]} /><Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={80} /></div>
    <Field label="How to reach them" value={f.reach} set={(reach) => setF({ ...f, reach })} maxLength={120} /><Field label="Notes for your club only" area value={f.notes} set={(notes) => setF({ ...f, notes })} maxLength={1000} /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Save</button></Acts></form>;
}
