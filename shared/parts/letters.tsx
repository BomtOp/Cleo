'use client';
import { plural, status, when } from '@cleo/shared';
import { useState } from 'react';
import { Acts, Btn, Field, Meter, None, Nums, Oops, Panel, Pick, Picks, Row, Rows, Small, Tag, TextBtn, TextLink } from '@/components/ui';
import { api, download, useAct, useApi } from '@/lib/data';
import { useGo } from '@/lib/route';

export type Paper = { id: number; kind: 'letter' | 'noc'; authority: string; addressed_to: string; title: string; status: string; version: number; needed_by: string | null; late: boolean; remarks: string; submitted_at: string | null; decided_at: string | null;
  owner: { id: number; name: string } | null; decider: { id: number; name: string } | null; can_edit: boolean; can_decide: boolean; files: { id: number; kind: string; name: string; size: number; created_at: string }[] };
export type Papers = { papers: Paper[]; counts: Record<string, number>; can_manage: boolean; suggested: { kind: string; authority: string; why: string }[] };
export const AUTHORITY: [string, string][] = [['principal', 'Principal'], ['director', 'Director'], ['hod', 'Head of department'], ['administration', 'Administration'], ['security', 'Security'], ['transport', 'Transport'], ['facilities', 'Facilities'], ['other', 'Someone else']];
export const forWhom = (a: string) => AUTHORITY.find(([k]) => k === a)?.[1] ?? a;
const SHOW: [string, string][] = [['', 'All of them'], ['approved', 'Approved'], ['waiting', 'Waiting'], ['trouble', 'Turned down or needs changes'], ['draft', 'Not sent']];
const pile = (s: string) => (s === 'approved' || s === 'draft' ? s : s === 'rejected' || s === 'revision' ? 'trouble' : 'waiting');

/** The event's official letters: how many are through, what comes next, and the letters it still needs. */
export function Letters({ id, crew }: { id: number; crew: boolean }) {
  const { data } = useApi<Papers>(`/events/${id}/papers`, 15000);
  const [show, setShow] = useState('');
  const { act, error, busy } = useAct();
  if (!data) return null;
  const n = data.counts;
  const all = data.papers;
  const list = all.filter((p) => !show || pile(p.status) === show);
  const next = all.filter((p) => p.needed_by && p.status !== 'approved').slice(0, 1)[0];
  return <>
    <Panel title="Permission passport">
      <Nums items={[[n.approved, 'approved'], [n.submitted + n.under_review, 'waiting'], [n.rejected + n.revision, 'need work']]} /><Meter part={n.approved} of={all.length} label={`${n.approved} of ${all.length} letters approved`} />
      {all.length ? <Small>{next ? `Next deadline: ${next.title}, ${when(next.needed_by!)}${next.owner ? `. ${next.owner.name} is on it` : ''}.` : n.approved === all.length ? 'Every letter is approved.' : 'No deadlines set.'}</Small> : <Small>Official letters to the Principal, security and others. Cleo writes the first draft from your event.</Small>}
      {all.length > 3 && <Field label="Show" value={show} set={setShow} options={SHOW} />}
      {!!list.length && <Rows>{list.map((p) => { const [is, word] = status('paper', p.status); return <Row key={p.id} title={crew ? p.title : <TextLink href={`/papers/${p.id}`}>{p.title}</TextLink>}
        detail={[`To ${forWhom(p.authority).toLowerCase()}`, p.owner?.name, p.needed_by && p.status !== 'approved' && `by ${when(p.needed_by)}`].filter(Boolean).join(', ')} end={<Tag is={p.late ? 'bad' : is}>{p.late ? `Late. ${word}` : word}</Tag>} />; })}</Rows>}
      {!!all.length && !list.length && <None>None like that.</None>}
      <Oops>{error}</Oops>
      {!!all.length && <Acts><Btn small busy={busy} onClick={() => act(() => download('passport', id))}>Save the passport as a PDF</Btn></Acts>}
    </Panel>
    {!!data.suggested.length && <Panel title="Letters you'll probably need"><Rows>{data.suggested.map((s) => <Row key={s.kind + s.authority} title={`${s.kind === 'noc' ? 'No objection certificate' : 'Letter'}, ${forWhom(s.authority).toLowerCase()}`} detail={s.why} />)}</Rows>
      <Small>Your college's own rules come first. You can change every word before sending.</Small><Acts><Btn go busy={busy} onClick={() => act((key) => api.post<{ made: number }>(`/events/${id}/papers/suggested`, undefined, key), 'Drafts are ready to read')}>{`Write ${data.suggested.length === 1 ? 'it' : 'them'} for me`}</Btn></Acts></Panel>}
    {data.can_manage && <NewLetter id={id} go={!data.suggested.length} />}
  </>;
}

function NewLetter({ id, go }: { id: number; go: boolean }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kind: 'letter', authority: 'principal' });
  const { act, error, busy } = useAct();
  const router = useGo();
  if (!open) return <Acts><Btn go={go} onClick={() => setOpen(true)}>Write a letter</Btn></Acts>;
  return <Panel title="Write a letter"><Picks><Pick on={f.kind === 'letter'} onClick={() => setF({ ...f, kind: 'letter' })}>Permission letter</Pick><Pick on={f.kind === 'noc'} onClick={() => setF({ ...f, kind: 'noc' })}>No objection certificate</Pick></Picks>
    <Field label="Who is it to?" value={f.authority} set={(authority) => setF({ ...f, authority })} options={AUTHORITY} /><Oops>{error}</Oops>
    <Acts><Btn small onClick={() => setOpen(false)}>Cancel</Btn><Btn go={go} busy={busy} onClick={() => act(async (key) => api.post<{ id: number }>(`/events/${id}/papers`, await api.get(`/events/${id}/papers/draft?kind=${f.kind}&authority=${f.authority}`), key), (r) => router.push(`/papers/${r.id}`))}>Start it</Btn></Acts></Panel>;
}

/** Letters waiting for this person's own answer. */
export function LettersForMe() {
  const { data } = useApi<{ id: number; title: string; status: string; needed_by: string | null; event: string }[]>('/me/papers');
  if (!data?.length) return null;
  return <Panel title={`${plural(data.length, 'letter')} to answer`}><Rows>{data.map((p) => <Row key={p.id} title={<TextLink href={`/papers/${p.id}`}>{p.title}</TextLink>} detail={`${p.event}${p.needed_by ? `, needed by ${when(p.needed_by)}` : ''}`} end={<Tag is="time">{p.status === 'submitted' ? 'New' : 'Reading'}</Tag>} />)}</Rows></Panel>;
}
export type Doc = { id: number; name: string; size: number; kind: string };
/** Files with a save button, and a way to take one off. */
export function Files({ list, edit }: { list: Doc[]; edit?: boolean }) {
  const { act, error } = useAct();
  if (!list.length) return <None>No files yet.</None>;
  return <><Rows>{list.map((d) => <Row key={d.id} title={d.name} detail={`${d.kind === 'signed' ? 'Signed copy, ' : ''}${Math.max(1, Math.round(d.size / 1024)).toLocaleString('en-IN')} KB`} end={<><TextBtn onClick={() => act(() => download('document', d.id))}>Save</TextBtn>{edit && <TextBtn onClick={() => act(() => api.del(`/documents/${d.id}`), 'Taken off')}>Remove</TextBtn>}</>} />)}</Rows><Oops>{error}</Oops></>;
}
