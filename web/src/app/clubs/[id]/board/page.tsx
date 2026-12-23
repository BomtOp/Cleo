'use client';
import { type Club, date } from '@cleo/shared';
import { useMemo, useState } from 'react';
import { ClubScreen } from '@/components/club-screen';
import { Acts, Field, fromLocal, None, Oops, Panel, Row, Rows, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useClub, useMe } from '@/lib/data';
import { useId } from '@/lib/route';

type ClubTask = NonNullable<Club['tasks']>[number];
const COLUMNS: [ClubTask['status'], string][] = [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']];

export default function Board() {
  const id = useId();
  const read = useClub(id);
  const me = useMe();
  const { act, error } = useAct();
  const tasks = read.data?.tasks ?? [];
  const late = tasks.filter((t) => t.status !== 'done' && t.due_at && +new Date(t.due_at) < Date.now()).length;
  const move = (t: ClubTask, to: ClubTask['status']) => act(() => api.patch(`/clubs/${id}/tasks/${t.id}`, { status: to }));
  return (
    <ClubScreen club={read.data} title={late ? `${late} running late` : 'The to-do board'} needs={[read, me]}>
      {COLUMNS.map(([key, name], i) => { const list = tasks.filter((t) => t.status === key); return (
        <Panel key={key} title={`${name}, ${list.length}`}>{list.length ? <Rows>{list.map((t) => <Row key={t.id} later={key === 'done'} title={t.title} detail={[t.assignee?.name ?? 'Nobody yet', t.due_at && `by ${date(t.due_at)}`].filter(Boolean).join(', ')}
          end={key !== 'done' && t.due_at && +new Date(t.due_at) < Date.now() ? <Tag is="bad">Late</Tag> : null}>
          <span style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>{i > 0 && <TextBtn onClick={() => move(t, COLUMNS[i - 1][0])}>Back to {COLUMNS[i - 1][1].toLowerCase()}</TextBtn>}{i < 2 && <TextBtn onClick={() => move(t, COLUMNS[i + 1][0])}>{i ? 'Done' : 'Start'}</TextBtn>}{!t.assignee && <TextBtn onClick={() => act(() => api.patch(`/clubs/${id}/tasks/${t.id}`, { assignee_id: me.data!.id }), "It's yours")}>I'll do it</TextBtn>}</span></Row>)}</Rows> : <None>Nothing here.</None>}</Panel>); })}
      <div className="stack"><Oops>{error}</Oops>{read.data && <Add club={read.data} />}<Month club={read.data} /></div>
    </ClubScreen>
  );
}

function Add({ club }: { club: Club }) {
  const [f, setF] = useState({ title: '', who: '', due: '' });
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${club.id}/tasks`, { title: f.title, assignee_id: Number(f.who) || null, due_at: f.due ? fromLocal(f.due) : null }, key), 'Added').then((r) => r && setF({ title: '', who: '', due: '' })); }}>
    <h2>Add something</h2><Field label="What needs doing?" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={120} />
    <Field label="Who?" value={f.who} set={(who) => setF({ ...f, who })} options={[['', 'Nobody yet'], ...(club.members ?? []).map((m): [number, string] => [m.user_id, m.name])]} /><Field label="By when?" type="datetime-local" value={f.due} set={(due) => setF({ ...f, due })} />
    <Oops>{error}</Oops><Acts><button className="btn go" aria-busy={busy}>Add it</button></Acts></form>;
}

/** Events and due dates on one month, so clashes show before they happen. */
function Month({ club }: { club?: Club }) {
  const [shift, setShift] = useState(0);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + shift, 1);
  const items = useMemo(() => {
    const m = new Map<string, { name: string; event: boolean }[]>();
    const add = (iso: string, name: string, event: boolean) => { const k = new Date(iso).toDateString(); m.set(k, [...(m.get(k) ?? []), { name, event }]); };
    club?.events.forEach((e) => add(e.starts_at, e.name, true));
    club?.tasks?.forEach((t) => t.due_at && t.status !== 'done' && add(t.due_at, t.title, false));
    return m;
  }, [club]);
  const blanks = (start.getDay() + 6) % 7;
  const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const list = Array.from({ length: days }, (_, i) => new Date(start.getFullYear(), start.getMonth(), i + 1));
  const busy = list.filter((d) => items.has(d.toDateString()));
  return <Panel title={start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}>
    <div className="month" aria-hidden>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <small key={i}>{d}</small>)}{Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
      {list.map((d) => { const has = items.get(d.toDateString()); return <span key={+d} className={`${has?.some((x) => x.event) ? 'ev' : has ? 'due' : ''} ${d.toDateString() === now.toDateString() ? 'today' : ''}`}>{d.getDate()}</span>; })}</div>
    {busy.length ? <Rows>{busy.map((d) => <Row key={+d} lead={<time>{d.getDate()}</time>} title={items.get(d.toDateString())!.map((x) => x.name).join(', ')} />)}</Rows> : <None>Nothing this month.</None>}
    <div style={{ display: 'flex', justifyContent: 'space-between' }}><TextBtn onClick={() => setShift(shift - 1)}>Month before</TextBtn><TextBtn onClick={() => setShift(shift + 1)}>Month after</TextBtn></div></Panel>;
}
