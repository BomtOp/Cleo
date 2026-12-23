'use client';
import { date, type Drive, status, when } from '@cleo/shared';
import { useState } from 'react';
import { atLeast, ClubScreen } from '@/components/club-screen';
import { Acts, Btn, Field, fromLocal, More, None, Oops, Panel, Row, Rows, Tag, TextBtn, toLocal } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Applicant = { id: number; name: string; answers: string[]; status: string; notes: string; interviewer: string | null; interview_at: string | null };

export default function Recruitment() {
  const id = useId();
  const club = useClub(id);
  const [pick, setPick] = useState<number | null>(null);
  const drives = club.data?.drives ?? [];
  const drive = drives.find((d) => d.id === pick) ?? drives[0];
  const people = useApi<Applicant[]>(drive && atLeast(club.data, 'lead') ? `/clubs/${id}/drives/${drive.id}/applications` : null);
  const waiting = people.data?.filter((a) => !['accepted', 'rejected'].includes(a.status)) ?? [];
  const decided = people.data?.filter((a) => ['accepted', 'rejected'].includes(a.status)) ?? [];
  return (
    <ClubScreen club={club.data} title={waiting.length ? `${waiting.length} ${waiting.length > 1 ? 'people want' : 'person wants'} in` : 'Find new people'} needs={drive ? [club, people] : [club]}>
      <div className="stack">
        {drive && drives.length > 1 && <Panel><Field label="Which round?" value={drive.id} set={(v) => setPick(Number(v))} options={drives.map((d) => [d.id, `${d.title}${d.is_open ? '' : ' (closed)'}`])} /></Panel>}
        {drive && (waiting.length ? waiting.map((a, i) => <Person key={a.id} a={a} drive={drive} club={id} next={!i} />) : <Panel><None>{drive.is_open ? `Nobody is waiting for an answer. Applications stay open until ${date(drive.closes_at)}.` : 'Everyone has an answer.'}</None></Panel>)}
        {!!decided.length && <Panel title="Answered"><Rows>{decided.map((a) => { const [s, w] = a.status === 'accepted' ? ['ok' as const, "They're in"] : ['time' as const, 'Said no']; return <Row key={a.id} title={a.name} detail={a.notes} end={<Tag is={s}>{w}</Tag>} />; })}</Rows></Panel>}
      </div>
      <div className="stack"><Open id={id} go={!waiting.length} /></div>
    </ClubScreen>
  );
}

function Person({ a, drive, club, next }: { a: Applicant; drive: Drive; club: number; next: boolean }) {
  const [at, setAt] = useState(toLocal(new Date(Date.now() + 864e5)));
  const [notes, setNotes] = useState(a.notes);
  const { act, error, busy } = useAct();
  const [s, w] = status('other', a.status);
  const decide = (to: string, said: string) => act(() => api.post(`/clubs/${club}/applications/${a.id}/decide`, { status: to, notes, interview_at: to === 'interview' ? fromLocal(at) : null }), said);
  return <Panel title={<span className="flex">{a.name} <Tag is={s}>{w}</Tag></span>}>
    {drive.questions.map((q, i) => <p key={i}><b>{q}</b><br />{a.answers[i]}</p>)}
    {a.interview_at && <small>Interview {when(a.interview_at)} with {a.interviewer}</small>}
    <Oops>{error}</Oops>
    <Acts><Btn small aria-busy={busy} onClick={() => decide('rejected', `${a.name} has been told`)}>Not this time</Btn><Btn go={next} aria-busy={busy} onClick={() => decide('accepted', `${a.name} is in the club`)}>Let them in</Btn></Acts>
    <More label="Meet them first, or add a note"><Field label="Note for the committee" value={notes} set={setNotes} maxLength={1000} /><Field label="Interview at" type="datetime-local" value={at} set={setAt} hint="20 minutes. Cleo stops you booking two at once." />
      <Acts><Btn small onClick={() => decide('shortlisted', 'Shortlisted')}>Shortlist</Btn><Btn aria-busy={busy} onClick={() => decide('interview', 'Interview booked')}>Book it</Btn></Acts></More></Panel>;
}

function Open({ id, go }: { id: number; go: boolean }) {
  const [f, setF] = useState({ title: '', description: '', closes: toLocal(new Date(Date.now() + 7 * 864e5)) });
  const [qs, setQs] = useState(['Why this club?']);
  const { act, error, busy } = useAct();
  return <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post(`/clubs/${id}/drives`, { title: f.title, description: f.description, questions: qs.filter((q) => q.trim()), closes_at: fromLocal(f.closes) }, key), "It's open. People see it on your club page").then((r) => r && setF({ ...f, title: '', description: '' })); }}>
    <h2>Open a round</h2><Field label="What for?" value={f.title} set={(title) => setF({ ...f, title })} required minLength={2} maxLength={100} placeholder="Design team, spring" /><Field label="Say a bit more" area value={f.description} set={(description) => setF({ ...f, description })} maxLength={1000} />
    <Field label="Closes" type="datetime-local" value={f.closes} set={(closes) => setF({ ...f, closes })} required />
    {qs.map((q, i) => <Field key={i} label={`Question ${i + 1}`} value={q} set={(v) => setQs(qs.map((x, k) => (k === i ? v : x)))} maxLength={200} hint={i ? 'Leave it empty to drop it' : undefined} />)}
    {qs.length < 8 && <TextBtn onClick={() => setQs([...qs, ''])}>Another question</TextBtn>}
    <Oops>{error}</Oops><Acts><button className={`btn ${go ? 'go' : ''}`} aria-busy={busy}>Open it</button></Acts></form>;
}
