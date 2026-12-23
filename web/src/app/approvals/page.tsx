'use client';
import { date, type EventOut, plural, ROLES, timeFull } from '@cleo/shared';
import Link from 'next/link';
import { useState } from 'react';
import { PeopleSearch } from '@/components/people-search';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Meter, None, Oops, Panel, Pick, Picks, Row, Rows, Tag } from '@/components/ui';
import { api, useAct, useApi, useMe } from '@/lib/data';

type Waiting = { id: number; step: number; approver_role: string; event: EventOut; readiness: number; my_turn: boolean };

export default function Approvals() {
  const me = useMe();
  const read = useApi<Waiting[]>('/approvals');
  const mine = read.data?.filter((a) => a.my_turn) ?? [];
  const rest = read.data?.filter((a) => !a.my_turn) ?? [];
  if (me.data?.campus_role === 'student') return <Screen title="Not yours to open"><Panel><p className="big">Faculty and the campus office approve events here. Your own event's approvals are on its team page.</p><Acts><Btn go href="/events">See what's on</Btn></Acts></Panel></Screen>;
  return (
    <Screen title={mine.length ? `${plural(mine.length, 'event')} to decide` : 'Nothing to sign'} needs={[me, read]}>
      <div className="stack">{mine.length ? mine.map((a, i) => <Decide key={a.id} a={a} go={!i} override={me.data!.campus_role === 'admin' && a.approver_role !== 'admin'} />) : <Panel><p className="big">New events land here when a club asks for approval.</p></Panel>}</div>
      <div className="stack">{!!rest.length && <Panel title="With someone else"><Rows>{rest.map((a) => <Row key={a.id} title={a.event.name} detail={a.event.club.name} end={<Tag is="time">{ROLES[a.approver_role]}</Tag>} />)}</Rows></Panel>}{me.data?.campus_role === 'admin' && <CampusRoles />}</div>
    </Screen>
  );
}

function Decide({ a, go, override }: { a: Waiting; go: boolean; override: boolean }) {
  const [reason, setReason] = useState('');
  const { act, error, busy } = useAct();
  const e = a.event;
  const send = (approve: boolean) => act(() => api.post(`/approvals/${a.id}/decide`, { approve, reason }), approve ? `You approved ${e.name}` : 'Sent back with your note');
  return <Panel title={e.name}><p className="big">{e.summary}</p><p>{e.club.name}. {date(e.starts_at)}, {timeFull(e.starts_at)} to {timeFull(e.ends_at)}. {plural(e.capacity, 'seat')}.</p>
    <Meter part={a.readiness} of={100} label={`${a.readiness} percent ready`} /><small>{a.readiness}% ready. <Link className="link" href={`/events/${e.id}/plan`}>Read the plan</Link></small>
    {override && <p className="oops">This step belongs to {ROLES[a.approver_role].toLowerCase()}. Deciding for them needs a reason and goes on the record.</p>}
    <Field label={override ? 'Reason' : 'Note (needed if you send it back)'} area value={reason} set={setReason} maxLength={500} /><Oops>{error}</Oops>
    <Acts><Btn small aria-busy={busy} disabled={!reason.trim()} onClick={() => send(false)}>Send back</Btn><Btn go={go} aria-busy={busy} disabled={override && !reason.trim()} onClick={() => send(true)}>Approve it</Btn></Acts></Panel>;
}

/** Only the campus office can make someone faculty. */
function CampusRoles() {
  const [role, setRole] = useState('faculty');
  const { act, error } = useAct();
  return <Panel title="Who can approve"><Picks>{['faculty', 'admin', 'student'].map((r) => <Pick key={r} on={role === r} onClick={() => setRole(r)}>{ROLES[r]}</Pick>)}</Picks><PeopleSearch label={`Make someone ${ROLES[role].toLowerCase()}`} action="Change" pick={(p) => act(() => api.put(`/users/${p.id}/campus-role?role=${role}`), `${p.name} is now ${ROLES[role].toLowerCase()}`)} /><Oops>{error}</Oops><None>Every change is kept on the record.</None></Panel>;
}
