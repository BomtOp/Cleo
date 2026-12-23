'use client';
import { date, ROLES, status, type Status, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { Bunting } from '@/components/bunting';
import { PeopleSearch } from '@/components/people-search';
import { Screen } from '@/components/screen';
import { Acts, Btn, Face, Field, fromLocal, More, None, Oops, Panel, Row, Rows, Switch, Tag, TextBtn, toLocal, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Conflict = { id: number; task: string; who: string; wanted: string; found: string; made_at: string };
const NEXT: Record<string, [string, string, string][]> = {
  draft: [['proposed', 'Send for approval', 'Sent to the approvers']], approved: [['live', 'Go live', 'You are live']],
  live: [['wrap_up', 'Start wrapping up', 'Wrapping up']], wrap_up: [['closed', 'Close the event', 'Closed. Well done']],
};
const SAY: Record<string, string> = {
  draft: 'Only your team can see this. When the plan is ready, send it for approval.', proposed: "It's with the people who approve events. You can keep editing the plan.",
  approved: 'Everyone who had to agree has agreed. People can sign up now.', live: "The event is on. When it's over, start wrapping up.",
  wrap_up: 'Finish the last jobs and problems, keep the lessons in Notes, then close it.', closed: 'This event is finished. Its record stays.', cancelled: 'This event was called off.',
};

export default function Team() {
  const id = useId();
  const read = useEvent(id);
  const { act, error, busy } = useAct();
  const [why, setWhy] = useState('');
  const e = read.data;
  const lead = e?.my_role === 'lead';
  const manage = lead || e?.my_role === 'organiser';
  const conflicts = useApi<Conflict[]>(manage ? `/events/${id}/conflicts` : null);
  const round = Math.max(0, ...(e?.approvals?.map((a) => a.round) ?? [0]));
  const steps = e?.approvals?.filter((a) => a.round === round) ?? [];
  const mark = (s: string): Status => (s === 'approved' ? 'ok' : s === 'rejected' ? 'bad' : 'time');
  const role = (r: string) => ROLES[r] ?? r;
  const title = !e ? '' : { draft: 'Send it for sign-off', proposed: `With ${role(steps.find((s) => s.status === 'pending')?.approver_role ?? 'faculty').toLowerCase()}`, approved: 'Signed off', live: "It's on", wrap_up: 'Wrapping up', closed: 'Finished', cancelled: 'Called off' }[e.status] ?? 'Team';
  const to = (s: string, said: string, reason = '') => act(() => api.post(`/events/${id}/status`, { to: s, reason }), () => { toast(said); setWhy(''); });
  return (
    <Screen title={title} event={e} needs={[read]} scene={e && <Bunting poles={[{ name: e.club.name, is: e.status === 'draft' ? 'time' : 'ok' }, ...(steps.length ? steps : [{ approver_role: 'faculty', status: 'pending' }]).map((s) => ({ name: role(s.approver_role), is: mark(s.status) })), { name: 'Live', is: ['live', 'wrap_up', 'closed'].includes(e.status) ? 'ok' as const : 'time' as const }]} />}>
      {e && <><div className="stack">
        <Panel><p className="big">{SAY[e.status]}</p>
          {e.status === 'draft' && steps.some((s) => s.status === 'rejected') && <Why items={steps.filter((s) => s.status === 'rejected').map((s) => ['bad', `${s.decided_by} sent it back: ${s.reason}`])} />}
          <Oops>{error}</Oops>
          {lead && !!NEXT[e.status] && <Acts>{NEXT[e.status].map(([s, t, said]) => <Btn key={s} go aria-busy={busy} onClick={() => to(s, said)}>{t}</Btn>)}</Acts>}
          {lead && !['closed', 'cancelled'].includes(e.status) && <More label={e.status === 'wrap_up' ? 'Go back' : 'Call it off or go back'}>
            {['proposed', 'approved'].includes(e.status) && <Acts><Btn aria-busy={busy} onClick={() => to('draft', 'Back in draft')}>Take it back to draft</Btn></Acts>}
            {e.status === 'wrap_up' ? <Acts><Btn aria-busy={busy} onClick={() => to('live', 'Live again')}>It's still going</Btn></Acts> : <><Field label="Why call it off?" value={why} set={setWhy} hint="Everyone with a ticket gets this message. It can't be undone." maxLength={500} /><Acts><Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('cancelled', 'Called off. Everyone has been told', why)}>Cancel the event</Btn></Acts></>}</More>}
        </Panel>
        <Panel title="Who decides">{steps.length ? <Rows>{steps.map((s) => <Row key={s.id} title={role(s.approver_role)} detail={[s.decided_by, s.reason].filter(Boolean).join(': ')} end={<Tag is={mark(s.status)}>{{ approved: 'Yes', rejected: 'Sent back', pending: 'Waiting', skipped: 'Not needed' }[s.status] ?? s.status}</Tag>} />)}</Rows> : <None>Faculty first. Bigger events also need the campus office.</None>}</Panel>
        {!!conflicts.data?.length && <Panel title="Offline mix-ups"><p>Someone changed a job without signal, and it had already moved on.</p><Rows>{conflicts.data.map((c) => <Row key={c.id} title={c.task} detail={`${c.who} says ${status('task', c.wanted)[1].toLowerCase()}, at ${timeFull(c.made_at)}. It's now ${status('task', c.found)[1].toLowerCase()}.`}><Acts><Btn small onClick={() => act(() => api.post(`/conflicts/${c.id}/settle`, { accept: false }), 'Left as it is')}>Leave it</Btn><Btn onClick={() => act(() => api.post(`/conflicts/${c.id}/settle`, { accept: true }), 'Changed')}>They're right</Btn></Acts></Row>)}</Rows></Panel>}
      </div>
      <div className="stack">
        <Panel title="Running it"><Rows>{e.members?.map((m) => <Row key={m.user_id} lead={<Face id={m.user_id} />} title={m.name} detail={`${role(m.role)}${m.can_approve_until && +new Date(m.can_approve_until) > Date.now() ? `. Can approve fixes until ${when(m.can_approve_until)}` : ''}`}>{lead && m.role === 'organiser' && <Trust id={id} who={m.user_id} on={!!m.can_approve_until && +new Date(m.can_approve_until) > Date.now()} until={e.ends_at} />}</Row>)}</Rows>
          {lead && <More label="Add an organiser"><PeopleSearch label="Who?" action="Add" pick={(p) => act(() => api.put(`/events/${id}/members`, { user_id: p.id, role: 'organiser' }), `${p.name} can help run it`)} /></More>}</Panel>
        <Panel title="Clubs"><Rows>{e.clubs?.map((c) => <Row key={c.id} title={c.name} detail={c.host ? 'Host' : c.can_edit ? 'Co-host. Can edit the plan' : 'Lends volunteers'} end={lead && !c.host ? <TextBtn onClick={() => act(() => api.del(`/events/${id}/clubs/${c.id}`), `${c.name} is out`)}>Remove</TextBtn> : null} />)}</Rows>
          {lead && <Acts><Btn href={`/clubs/${e.club.id}/network`}>Ask another club</Btn></Acts>}</Panel>
        {manage && <Details key={e.capacity + e.summary} id={id} capacity={e.capacity} summary={e.summary} dates={`${date(e.starts_at)}, ${timeFull(e.starts_at)} to ${timeFull(e.ends_at)}`} />}
      </div></>}
    </Screen>
  );
}

/** Lend someone the right to approve fixes, only until a set time. */
function Trust({ id, who, on, until }: { id: number; who: number; on: boolean; until: string }) {
  const [end, setEnd] = useState(toLocal(until));
  const { act, error } = useAct();
  const set = (v: string | null) => act(() => api.put(`/events/${id}/members`, { user_id: who, role: 'organiser', can_approve_until: v }), v ? 'They can approve fixes now' : 'Taken back');
  return <>{!on && <Field label="Until when?" type="datetime-local" value={end} set={setEnd} />}<Switch on={on} set={(v) => set(v ? fromLocal(end) : null)}>Can approve fixes</Switch><Oops>{error}</Oops></>;
}
function Details({ id, capacity, summary, dates }: { id: number; capacity: number; summary: string; dates: string }) {
  const [f, setF] = useState({ capacity: String(capacity), summary });
  const { act, error, busy } = useAct();
  return <Panel title="Details"><p>{dates}</p><form onSubmit={(e) => { e.preventDefault(); act(() => api.patch(`/events/${id}`, { capacity: Number(f.capacity), summary: f.summary }), 'Saved'); }}><Field label="Seats" type="number" min={1} value={f.capacity} set={(capacity) => setF({ ...f, capacity })} hint="More seats let people in from the waitlist." /><Field label="Line for the poster" area value={f.summary} set={(summary) => setF({ ...f, summary })} maxLength={1000} /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Save</button></Acts></form></Panel>;
}
