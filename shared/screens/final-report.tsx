'use client';
import { plural, rupees, timeFull, when } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Meter, More, None, Nums, Oops, P, Panel, Row, Rows, Small, Stack, Tag, TextBtn, TextLink, Time } from '@/components/ui';
import { api, download, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Report = { status: string; template: string; version: number; remarks: string; words: Record<string, string>; labels: Record<string, string>; templates: Record<string, string>; over: boolean; can_edit: boolean; can_check: boolean;
  data: { event: { objectives: string; summary: string }; people: { registered: number; came: number; volunteers: number; hours: number }; money: { planned: number; spent: number; arrived: number; tickets: number }; programme: { title: string; planned: string; began: string | null; status: string; late: number | null }[];
    guests: { name: string }[]; problems: { title: string; status: string; fix: string | null; minutes: number | null }[]; reviews: { count: number; average: number | null }; tasks: { all: number; done: number; late: { title: string; minutes: number }[]; open: string[] }; photos: number; papers: unknown[]; committee: unknown[] };
  autopsy: { name: string; planned: number | string; actual: number | string; ok: boolean; note: string }[]; previous: { id: number; name: string; chosen: boolean } | null; compare: { name: string; now: number | null; then: number | null; money: boolean; better: boolean | null }[]; editions: { id: number; name: string }[];
  versions: { id: number; version: number; at: string; by: string | null; template: string }[]; updated_by: string | null; updated_at: string | null };
const SAY: Record<string, string> = { draft: 'Cleo fills in the figures. You add the story.', submitted: "It's with faculty. The figures are fixed as they were when you sent it.", reviewed: 'Faculty have read it. It still needs their approval.', approved: 'Approved. This is the version on record.' };
const HINT: Record<string, string> = { objectives: 'Left empty, the event page is used', description: 'Left empty, the event summary is used', winners: 'One competition per line', commitments: 'Payments to make, things to return, promises to keep' };

export default function FinalReport() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Report>(`/events/${id}/final-report`);
  const r = read.data;
  const { act, error, busy } = useAct();
  const word: Record<string, string> = { draft: 'Draft', submitted: 'With faculty', reviewed: 'Read by faculty', approved: 'Approved' };
  const show = (n: number | null, money: boolean) => (n === null ? 'Not known' : money ? rupees(n) : String(n));
  return <Screen title={r ? `${word[r.status]}, version ${r.version}` : 'Final report'} event={event.data} needs={[event, read]} wide>{r && <>
    <Stack>
      <Panel title={r.over ? 'The report' : 'The event so far'}><Big>{SAY[r.status]}</Big>{!!r.remarks && r.status !== 'submitted' && <P>Faculty said: “{r.remarks}”</P>}
        <Nums items={[[r.data.people.came, `came of ${r.data.people.registered}`], [r.data.people.volunteers, `volunteers, ${r.data.people.hours} hours`], [r.data.reviews.average ?? '0', r.data.reviews.count ? `from ${plural(r.data.reviews.count, 'review')}` : 'no reviews yet']]} />
        <Oops>{error}</Oops><Acts><Btn small busy={busy} onClick={() => act(() => download('report', id))}>Save as PDF</Btn>
          {r.can_edit && r.over && <Btn go busy={busy} onClick={() => act(() => api.post(`/events/${id}/final-report/status`, { to: 'submitted' }), 'Sent to faculty')}>Send to faculty</Btn>}</Acts>
        {r.can_edit && !r.over && <Small>You can send it once the event is wrapping up.</Small>}</Panel>
      {r.can_check && <Check id={id} status={r.status} />}
      {r.can_edit && <Words key={r.version} id={id} r={r} />}
      {!r.can_edit && Object.entries(r.words).some(([, v]) => v) && <Panel title="In their words"><Rows>{Object.entries(r.words).filter(([, v]) => v).map(([k, v]) => <Row key={k} title={r.labels[k]} detail={v} />)}</Rows></Panel>}
      <Panel title="Planned and what happened">{r.autopsy.length ? <Rows>{r.autopsy.map((a) => <Row key={a.name} title={a.name} detail={`Planned ${a.planned}, real ${a.actual}${a.note ? `. ${a.note}` : ''}`} end={<Tag is={a.ok ? 'ok' : 'bad'}>{a.ok ? 'As planned' : 'Off plan'}</Tag>} />)}</Rows> : <None>This fills in once jobs finish and people check in.</None>}</Panel>
      {r.data.programme.some((i) => i.began) && <Panel title="What started when"><Rows>{r.data.programme.map((i, n) => <Row key={n} lead={<Time>{timeFull(i.planned)}</Time>} title={i.title} detail={i.began ? `Started ${timeFull(i.began)}` : i.status === 'cancelled' ? 'Cancelled' : 'Start not recorded'} end={i.late !== null ? <Tag is={i.late > 5 ? 'bad' : 'ok'}>{i.late > 5 ? `${i.late} min late` : 'On time'}</Tag> : null} />)}</Rows></Panel>}
    </Stack>
    <Stack>
      <Panel title="Compared with last time">{r.previous ? <><Small>Against {r.previous.name}.</Small><Rows>{r.compare.map((c) => <Row key={c.name} title={c.name} detail={`Was ${show(c.then, c.money)}`} end={c.better === null ? <Time>{show(c.now, c.money)}</Time> : <Tag is={c.better ? 'ok' : 'bad'}>{show(c.now, c.money)}</Tag>} />)}</Rows></> : <None>No earlier edition found.</None>}
        {!!r.editions.length && event.data?.my_role !== 'faculty' && <Field label="Compare with" value={r.previous?.chosen ? String(r.previous.id) : ''} set={(v) => act(() => api.patch(`/events/${id}`, { previous_id: Number(v) || null }), 'Compared')} options={[['', 'The last edition with this name'], ...r.editions.map((e): [number, string] => [e.id, e.name])]} />}</Panel>
      <Panel title="Problems">{r.data.problems.length ? <Rows>{r.data.problems.map((p, i) => <Row key={i} title={p.title} detail={p.fix ?? (p.status === 'resolved' ? 'Sorted by hand' : 'Not sorted')} end={p.minutes !== null ? `${p.minutes} min` : null} />)}</Rows> : <None>None were reported.</None>}</Panel>
      <Panel title="Money"><Meter part={r.data.money.spent} of={r.data.money.planned} label="Spent of planned" /><P>{`${rupees(r.data.money.spent)} spent of ${rupees(r.data.money.planned)}. ${rupees(r.data.money.arrived + r.data.money.tickets)} came in.`}</P></Panel>
      <Panel title="Also in it"><P>{`${plural(r.data.committee.length, 'committee place')}, ${plural(r.data.guests.length, 'guest')}, ${plural(r.data.papers.length, 'permission')} and ${plural(r.data.photos, 'photo')}.`}</P><TextLink href={`/events/${id}/notes`}>Lessons are kept in History</TextLink></Panel>
      <Panel title="Versions">{r.versions.length ? <Rows>{r.versions.map((v) => <Row key={v.id} title={`Version ${v.version}`} detail={`${v.template}. ${when(v.at)}${v.by ? `, ${v.by}` : ''}`} end={<TextBtn onClick={() => act(() => download('report-version', v.id))}>Save</TextBtn>} />)}</Rows> : <None>Each time it's sent, that version is kept here.</None>}</Panel>
    </Stack></>}</Screen>;
}

function Words({ id, r }: { id: number; r: Report }) {
  const [words, setWords] = useState(r.words);
  const [template, setTemplate] = useState(r.template);
  const { act, error, busy } = useAct();
  return <Panel title="Your part"><Field label="Kind of report" value={template} set={setTemplate} options={Object.entries(r.templates)} />
    {Object.entries(r.labels).map(([k, label]) => <Field key={k} label={label} area value={words[k]} set={(v) => setWords({ ...words, [k]: v })} hint={HINT[k]} maxLength={4000} />)}
    <Oops>{error}</Oops><Acts><Btn busy={busy} onClick={() => act(() => api.put(`/events/${id}/final-report`, { template, words }), 'Saved')}>Save</Btn></Acts>{r.updated_at && <Small>Last saved {when(r.updated_at)} by {r.updated_by}.</Small>}</Panel>;
}
function Check({ id, status }: { id: number; status: string }) {
  const [remarks, setRemarks] = useState('');
  const { act, error, busy } = useAct();
  const send = (to: string, said: string) => act(() => api.post(`/events/${id}/final-report/status`, { to, remarks }), said);
  return <Panel title="Your check"><Field label="Remarks (needed to send it back)" area value={remarks} set={setRemarks} maxLength={1000} /><Oops>{error}</Oops><Acts><Btn small busy={busy} disabled={!remarks.trim()} onClick={() => send('draft', 'Sent back')}>Send back</Btn><Btn go busy={busy} onClick={() => send('approved', 'Approved')}>Approve it</Btn></Acts>{status === 'submitted' && <More label="Not ready to decide?"><TextBtn onClick={() => send('reviewed', 'Marked as read')}>Mark it as read</TextBtn></More>}</Panel>;
}
