'use client';
import { type Asked, date, type EventOut, plural, ROLES, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { LettersForMe } from '../parts/letters';
import { PeopleSearch } from '../parts/people-search';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Meter, None, Oops, P, Panel, Pick, Picks, Row, Rows, Small, Stack, Tag, TextLink } from '@/components/ui';
import { api, useAct, useApi, useMe } from '@/lib/data';

type Waiting = { id: number; step: number; approver_role: string; event: EventOut; readiness: number; my_turn: boolean };

export default function Approvals() {
  const me = useMe();
  const student = me.data?.campus_role === 'student';
  const read = useApi<Waiting[]>(!!me.data && !student && '/approvals');
  const asked = useApi<Asked[]>('/me/permissions');
  const mine = read.data?.filter((a) => a.my_turn) ?? [];
  const rest = read.data?.filter((a) => !a.my_turn) ?? [];
  const letters = useApi<unknown[]>('/me/papers');
  const total = mine.length + (asked.data?.length ?? 0) + (letters.data?.length ?? 0);
  return (
    <Screen title={total ? `${plural(total, 'thing')} to decide` : 'Nothing to sign'} needs={student ? [me, asked] : [me, read, asked]}>
      <Stack><LettersForMe />{asked.data?.map((p, i) => <Answer key={p.id} p={p} go={!i && !mine.length} />)}{mine.length ? mine.map((a, i) => <Decide key={a.id} a={a} go={!i} override={me.data!.campus_role === 'admin' && a.approver_role !== 'admin'} />) : !total && <Panel><Big>{student ? 'When a team needs your permission for something, it lands here.' : 'New events and requests land here when a club needs your yes.'}</Big></Panel>}</Stack>
      <Stack>{!!rest.length && <Panel title="With someone else"><Rows>{rest.map((a) => <Row key={a.id} title={a.event.name} detail={a.event.club.name} end={<Tag is="time">{ROLES[a.approver_role]}</Tag>} />)}</Rows></Panel>}{me.data?.campus_role === 'admin' && <><CampusRoles /><Panel title="The college"><P>The letterhead on every letter, and the exam dates and holidays everyone sees.</P><Acts><Btn small href="/me/college">Letterhead</Btn><Btn small href="/calendar">Dates</Btn></Acts></Panel></>}</Stack>
    </Screen>
  );
}

function Decide({ a, go, override }: { a: Waiting; go: boolean; override: boolean }) {
  const [reason, setReason] = useState('');
  const { act, error, busy } = useAct();
  const e = a.event;
  const send = (approve: boolean) => act(() => api.post(`/approvals/${a.id}/decide`, { approve, reason }), approve ? `You approved ${e.name}` : 'Sent back with your note');
  return <Panel title={e.name}><Big>{e.summary}</Big><P>{e.club.name}. {date(e.starts_at)}, {timeFull(e.starts_at)} to {timeFull(e.ends_at)}. {plural(e.capacity, 'seat')}.</P>
    <Meter part={a.readiness} of={100} label={`${a.readiness} percent ready`} /><Small>{a.readiness}% ready. </Small><TextLink href={`/events/${e.id}/plan`}>Read the plan</TextLink>
    {override && <P>This step belongs to {ROLES[a.approver_role].toLowerCase()}. Deciding for them needs a reason and goes on the record.</P>}
    <Field label={override ? 'Reason' : 'Note (needed if you send it back)'} area value={reason} set={setReason} maxLength={500} /><Oops>{error}</Oops>
    <Acts><Btn small busy={busy} disabled={!reason.trim()} onClick={() => send(false)}>Send back</Btn><Btn go={go} busy={busy} disabled={override && !reason.trim()} onClick={() => send(true)}>Approve it</Btn></Acts></Panel>;
}

/** One request from a team's permission board. */
function Answer({ p, go }: { p: Asked; go: boolean }) {
  const [reason, setReason] = useState('');
  const { act, error, busy } = useAct();
  const send = (yes: boolean) => act(() => api.post(`/permissions/${p.id}/decide`, { yes, reason }), yes ? 'You said yes. They know' : 'You said no. They know why');
  return <Panel title={p.title}>{!!p.detail && <Big>{p.detail}</Big>}<P>For {p.holder} at {p.event.name}. {p.asked_by} asked{p.needed_by && `, and needs it by ${when(p.needed_by)}`}.</P>
    <Field label="Note (needed if you say no)" area value={reason} set={setReason} maxLength={300} /><Oops>{error}</Oops>
    <Acts><Btn small busy={busy} disabled={!reason.trim()} onClick={() => send(false)}>Say no</Btn><Btn go={go} busy={busy} onClick={() => send(true)}>Say yes</Btn></Acts></Panel>;
}

/** Only the campus office can make someone faculty. */
function CampusRoles() {
  const [role, setRole] = useState('faculty');
  const { act, error } = useAct();
  return <Panel title="Who can approve"><Picks>{['faculty', 'admin', 'student'].map((r) => <Pick key={r} on={role === r} onClick={() => setRole(r)}>{ROLES[r]}</Pick>)}</Picks><PeopleSearch label={`Make someone ${ROLES[role].toLowerCase()}`} action="Change" pick={(p) => act(() => api.put(`/users/${p.id}/campus-role?role=${role}`), `${p.name} is now ${ROLES[role].toLowerCase()}`)} /><Oops>{error}</Oops><None>Every change is kept on the record.</None></Panel>;
}
