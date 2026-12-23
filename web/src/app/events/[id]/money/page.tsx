'use client';
import { rupees, when } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Field, fromLocal, toLocal, Meter, More, None, Oops, Panel, Pick, Picks, Row, Rows, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Line = { id: number; kind: 'income' | 'expense'; label: string; planned: number; actual: number; contact: string | null };
type Budget = { lines: Line[]; totals: Record<'planned_income' | 'actual_income' | 'planned_expense' | 'actual_expense', number>;
  promises: { id: number; title: string; sponsor: string; due_at: string; done_at: string | null; late: boolean }[]; contacts: { id: number; name: string; kind: string }[] };
const num = (s: string) => Math.round(Number(s.replace(/[,₹\s]/g, '')));

export default function Money() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Budget>(`/events/${id}/budget`);
  const { act, error } = useAct();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const b = read.data;
  const t = b?.totals;
  const left = t ? t.planned_expense - t.actual_expense : 0;
  const lines = (kind: string) => b?.lines.filter((l) => l.kind === kind) ?? [];
  return (
    <Screen title={!b?.lines.length ? 'Money' : left >= 0 ? `${rupees(left)} left` : `${rupees(-left)} over`} event={event.data} needs={[event, read]}>
      <Panel title="Spending">
        {t && <><Meter part={t.actual_expense} of={t.planned_expense} label={`${rupees(t.actual_expense)} of ${rupees(t.planned_expense)} spent`} /><small>{rupees(t.actual_expense)} spent of {rupees(t.planned_expense)} planned</small></>}
        {lines('expense').length ? <Rows>{lines('expense').map((l) => <LineRow key={l.id} id={id} l={l} manage={manage} />)}</Rows> : <None>Nothing planned yet.</None>}
        <h2 style={{ marginTop: 22 }}>Coming in</h2>
        {t && <small>{rupees(t.actual_income)} arrived of {rupees(t.planned_income)} expected</small>}
        {lines('income').length ? <Rows>{lines('income').map((l) => <LineRow key={l.id} id={id} l={l} manage={manage} />)}</Rows> : <None>No income yet.</None>}
      </Panel>
      <div className="stack">
        {manage && <AddLine id={id} contacts={b?.contacts ?? []} />}
        <Panel title="Promised to sponsors">
          {b?.promises.length ? <Rows>{b.promises.map((p) => <Row key={p.id} title={p.title} detail={`${p.sponsor}, by ${when(p.due_at)}`} end={p.done_at ? <Tag is="ok">Done</Tag> : manage ? <TextBtn onClick={() => act(() => api.post(`/events/${id}/promises/${p.id}/done`), 'Kept')}>Mark done</TextBtn> : <Tag is={p.late ? 'bad' : 'time'}>{p.late ? 'Late' : 'To do'}</Tag>}>{p.late && manage && <Tag is="bad">This is late</Tag>}</Row>)}</Rows> : <None>No promises to keep.</None>}
          <Oops>{error}</Oops>
          {manage && <More label="Add a promise"><AddPromise id={id} contacts={b?.contacts ?? []} /></More>}
        </Panel>
        <Panel><small>This keeps track of money. It doesn't take payments.</small></Panel>
      </div>
    </Screen>
  );
}

function LineRow({ id, l, manage }: { id: number; l: Line; manage: boolean }) {
  const [edit, setEdit] = useState<string | null>(null);
  const { act, error, busy } = useAct();
  return <Row title={l.label} detail={`Planned ${rupees(l.planned)}${l.contact ? `, ${l.contact}` : ''}`} end={<><time>{rupees(l.actual)}</time>{manage && edit === null && <TextBtn aria-label={`Change ${l.label}`} onClick={() => setEdit(String(l.actual))}>Change</TextBtn>}</>}>
    {edit !== null && <form onSubmit={(e) => { e.preventDefault(); act(() => api.patch(`/events/${id}/budget/${l.id}`, { actual: num(edit) }), 'Saved').then((r) => r && setEdit(null)); }}><Field label={l.kind === 'expense' ? 'Really spent, in rupees' : 'Really arrived, in rupees'} value={edit} set={setEdit} inputMode="numeric" /><Oops>{error}</Oops>
      <Acts><button type="button" className="btn sm" onClick={() => setEdit(null)}>Cancel</button><button className="btn" aria-busy={busy} disabled={!(num(edit) >= 0)}>Save</button></Acts></form>}</Row>;
}

function AddLine({ id, contacts }: { id: number; contacts: Budget['contacts'] }) {
  const [f, setF] = useState({ kind: 'expense', label: '', planned: '', actual: '', contact: '' });
  const [bad, setBad] = useState('');
  const { act, error, busy } = useAct();
  return <form className="panel" noValidate onSubmit={(e) => { e.preventDefault(); const [p, a] = [num(f.planned || '0'), num(f.actual || '0')]; if (f.label.trim().length < 2 || !(p >= 0) || !(a >= 0) || p + a === 0) return setBad('Say what it is for and a number, like 450.'); setBad('');
    act(() => api.post(`/events/${id}/budget`, { kind: f.kind, label: f.label, planned: p, actual: a, contact_id: Number(f.contact) || null }), 'Added').then((r) => r && setF({ ...f, label: '', planned: '', actual: '' })); }}>
    <h2>Add a line</h2>
    <Picks><Pick on={f.kind === 'expense'} onClick={() => setF({ ...f, kind: 'expense' })}>Going out</Pick><Pick on={f.kind === 'income'} onClick={() => setF({ ...f, kind: 'income' })}>Coming in</Pick></Picks>
    <Field label="What for?" value={f.label} set={(label) => setF({ ...f, label })} maxLength={100} />
    <div className="pair"><Field label="Planned (₹)" value={f.planned} set={(planned) => setF({ ...f, planned })} inputMode="numeric" /><Field label="So far (₹)" value={f.actual} set={(actual) => setF({ ...f, actual })} inputMode="numeric" /></div>
    {!!contacts.length && <Field label="Who with? (optional)" value={f.contact} set={(contact) => setF({ ...f, contact })} options={[['', 'Nobody'], ...contacts.map((c): [number, string] => [c.id, c.name])]} />}
    <Oops>{bad || error}</Oops><Acts><button className="btn go" aria-busy={busy}>Add it</button></Acts></form>;
}

function AddPromise({ id, contacts }: { id: number; contacts: Budget['contacts'] }) {
  const [f, setF] = useState({ contact: String(contacts.find((c) => c.kind === 'sponsor')?.id ?? ''), title: '', due: toLocal(new Date(Date.now() + 864e5)) });
  const { act, error, busy } = useAct();
  if (!contacts.length) return <None>Add the sponsor to your club's contacts first.</None>;
  return <form onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/events/${id}/promises`, { contact_id: Number(f.contact), title: f.title, due_at: fromLocal(f.due) }), 'Added').then((r) => r && setF({ ...f, title: '' })); }}>
    <Field label="Sponsor" value={f.contact} set={(contact) => setF({ ...f, contact })} options={contacts.map((c) => [c.id, c.name])} /><Field label="What did you promise?" value={f.title} set={(title) => setF({ ...f, title })} required maxLength={120} />
    <Field label="By when?" type="datetime-local" value={f.due} set={(due) => setF({ ...f, due })} required /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Add the promise</button></Acts></form>;
}
