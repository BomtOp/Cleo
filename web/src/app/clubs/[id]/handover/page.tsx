'use client';
import { cap, date, plural } from '@cleo/shared';
import { useState } from 'react';
import { atLeast, ClubScreen } from '@/components/club-screen';
import { Crowd } from '@/components/screen';
import { Acts, Btn, Field, Mark, Meter, More, None, Oops, Panel, Row, Rows, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useClub, useMe } from '@/lib/data';
import { useId } from '@/lib/route';

type Item = { id: number; kind: string; title: string; detail: string; acknowledged_at: string | null };
type Hand = { id: number; label: string; status: string; created_at: string; incoming: { id: number; name: string }; items: Item[] };
const KINDS: [string, string][] = [['note', 'Things nobody wrote down'], ['task', 'Still to do'], ['custody', 'Who has what'], ['role', 'Who did what'], ['contact', 'People to know'], ['runbook', 'How we ran things']];

export default function HandoverPage() {
  const id = useId();
  const club = useClub(id);
  const me = useMe();
  const read = useApi<Hand[]>(`/clubs/${id}/handovers`);
  const { act, error, busy } = useAct();
  const h = read.data?.find((x) => x.status === 'open');
  const old = read.data?.filter((x) => x.status !== 'open') ?? [];
  const president = atLeast(club.data, 'president');
  const mine = h?.incoming.id === me.data?.id;
  const done = h?.items.filter((i) => i.acknowledged_at).length ?? 0;
  const left = h ? h.items.length - done : 0;
  return (
    <ClubScreen club={club.data} title={!h ? 'Hand over the club' : left ? `${left} left to pass on` : 'Ready to hand over'} needs={[club, me, read]}
      scene={h && me.data ? <Crowd people={[{ id: club.data?.members?.find((m) => m.role === 'president')?.user_id ?? 0, name: club.data?.members?.find((m) => m.role === 'president')?.name ?? 'Now', note: 'Now' }, { id: h.incoming.id, name: h.incoming.name, note: 'Next' }]} /> : undefined}>
      {h ? <>
        <Panel title={`For ${h.label}`}>
          <Meter part={done} of={h.items.length} label={`${done} of ${h.items.length} passed on`} />
          <p className="big" style={{ marginTop: 10 }}>{mine ? 'Read each one. Tick it when it makes sense to you.' : `${h.incoming.name} ticks each item off once they understand it.`}</p>
          <Oops>{error}</Oops>
          {KINDS.map(([k, title]) => { const list = h.items.filter((i) => i.kind === k); return !!list.length && <div key={k}><h2 style={{ marginTop: 20 }}>{title}</h2><Rows>{list.map((i) => <Row key={i.id} title={i.title} detail={i.detail} end={i.acknowledged_at ? <Tag is="ok">Got it</Tag> : mine ? <TextBtn onClick={() => act(() => api.post(`/clubs/${id}/handovers/${h.id}/items/${i.id}/ack`))}>Got it</TextBtn> : <Tag is="time">Not yet</Tag>} />)}</Rows></div>; })}
        </Panel>
        <div className="stack">
          {atLeast(club.data, 'lead') && <Note club={id} h={h.id} />}
          {president && <Panel title="Pass the keys"><p>{left ? `This opens when all ${plural(h.items.length, 'item')} are ticked.` : `${h.incoming.name} becomes president and you become a member, at the same moment.`}</p><Acts><Btn go={!left} disabled={!!left} aria-busy={busy} onClick={() => act(() => api.post(`/clubs/${id}/handovers/${h.id}/complete`), `${h.incoming.name} is president now`)}>Hand over the club</Btn></Acts></Panel>}
        </div>
      </> : president ? <Start id={id} members={club.data?.members?.filter((m) => m.user_id !== me.data?.id) ?? []} /> : <Panel><p className="big">No handover right now. The president starts one when it's time.</p></Panel>}
      {!!old.length && <Panel title="Before"><Rows>{old.map((o) => <Row key={o.id} title={`${o.label}, to ${o.incoming.name}`} detail={date(o.created_at)} end={<Mark is="ok" />}><More label={plural(o.items.length, 'item')}><Rows>{o.items.map((i) => <Row key={i.id} title={i.title} detail={i.detail || cap(i.kind)} />)}</Rows></More></Row>)}</Rows></Panel>}
    </ClubScreen>
  );
}
function Note({ club, h }: { club: number; h: number }) {
  const [f, setF] = useState({ title: '', detail: '' });
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${club}/handovers/${h}/notes`, f, key), 'Added').then((r) => r && setF({ title: '', detail: '' })); }}><h2>Something only you know?</h2>
    <Field label="In a few words" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={120} placeholder="The hall key sticks" /><Field label="More" area value={f.detail} set={(detail) => setF({ ...f, detail })} maxLength={2000} hint="Don't write passwords here. Pass those on in person." /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Add it</button></Acts></form>;
}
function Start({ id, members }: { id: number; members: { user_id: number; name: string }[] }) {
  const y = new Date().getFullYear() + 1;
  const [f, setF] = useState({ who: '', label: `${y}-${String((y + 1) % 100).padStart(2, '0')}` });
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${id}/handovers`, { incoming_president_id: Number(f.who), label: f.label }, key), 'Everything is gathered'); }}><p className="big">I'll gather the open jobs, who holds what, contacts and past plans into one list. You stay president until every item is ticked.</p>
    <Field label="Who's next?" value={f.who} set={(who) => setF({ ...f, who })} required options={[['', 'Pick a member'], ...members.map((m): [number, string] => [m.user_id, m.name])]} /><Field label="For which year?" value={f.label} set={(label) => setF({ ...f, label })} required minLength={4} maxLength={20} />
    <Oops>{error}</Oops><Acts><button className="btn go" aria-busy={busy}>Gather everything</button></Acts></form>;
}
