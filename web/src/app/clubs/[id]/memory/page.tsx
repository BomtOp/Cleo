'use client';
import { date, plural } from '@cleo/shared';
import Link from 'next/link';
import { useState } from 'react';
import { atLeast, ClubScreen } from '@/components/club-screen';
import { Acts, Field, Meter, More, None, Panel, Row, Rows, Why } from '@/components/ui';
import { useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Runbook = { id: number; title: string; created_at: string; lessons: string; problems: string[]; tasks: { key: string; title: string; team: string; length: number; people: number }[] };
type Insights = { events: { id: number; name: string; starts_at: string; tasks: number; done: number; on_time: number; problems: number }[]; hours: { name: string; hours: number }[]; answers: Record<string, number> };
type Patterns = { based_on: number; enough: boolean; teams: { team: string; tasks: number; late_share: number; typical_late: number; worst: number }[] };

export default function Memory() {
  const id = useId();
  const club = useClub(id);
  const lead = atLeast(club.data, 'lead');
  const books = useApi<Runbook[]>(`/clubs/${id}/runbooks`);
  const insights = useApi<Insights>(lead ? `/clubs/${id}/insights` : null);
  const patterns = useApi<Patterns>(lead ? `/clubs/${id}/patterns` : null);
  const n = insights.data;
  const yes = (n?.answers.accepted ?? 0) + (n?.answers.active ?? 0) + (n?.answers.completed ?? 0);
  const no = (n?.answers.declined ?? 0) + (n?.answers.expired ?? 0);
  const most = Math.max(1, ...(n?.hours.map((h) => h.hours) ?? []));
  return (
    <ClubScreen club={club.data} title="What the club remembers" needs={[club, books]}>
      <div className="stack"><Search id={id} />
        <Panel title="Plans that worked">{books.data?.length ? <Rows>{books.data.map((b) => <Row key={b.id} title={b.title} detail={`${plural(b.tasks.length, 'job')}. ${b.lessons}`}><More label="Read it">
          {!!b.problems.length && <Why items={b.problems.map((p) => ['time', p])} />}<Rows>{b.tasks.map((t) => <Row key={t.key} title={t.title} detail={`${t.team ? `${t.team}, ` : ''}${plural(t.people, 'person', 'people')}`} end={<time>{t.length} min</time>} />)}</Rows></More></Row>)}</Rows> : <None>Nothing kept yet. When an event wraps up, open its Notes and choose “Keep for next year”.</None>}</Panel></div>
      {lead && <div className="stack">
        <Panel title="Teams that run late">{!patterns.data ? <div className="sk" /> : patterns.data.enough ? <Rows>{patterns.data.teams.map((t) => <Row key={t.team} title={t.team} detail={`Late on ${Math.round(t.late_share * 100)}% of ${t.tasks} jobs. Usually ${t.typical_late} min, at worst ${t.worst} min`} />)}</Rows> : <None>{patterns.data.based_on ? `Only ${plural(patterns.data.based_on, 'finished job')} so far. That's too few to say anything fair.` : 'No finished events to learn from yet.'}</None>}</Panel>
        {n && <><Panel title="Events so far">{n.events.length ? <Rows>{n.events.map((e) => <Row key={e.id} title={<Link href={`/events/${e.id}/notes`}>{e.name}</Link>} detail={`${date(e.starts_at)}. ${e.done} of ${e.tasks} jobs done, ${e.on_time} on time, ${plural(e.problems, 'problem')}`} />)}</Rows> : <None>No events yet.</None>}{yes + no > 0 && <small>People said yes to {yes} of {yes + no} shifts.</small>}</Panel>
          <Panel title="Who carries the load">{n.hours.length ? <Rows>{n.hours.map((h) => <Row key={h.name} title={h.name} detail={<Meter part={h.hours} of={most} label={`${h.hours} hours`} />} end={<time>{h.hours} h</time>} />)}</Rows> : <None>No shifts yet.</None>}</Panel></>}
      </div>}
    </ClubScreen>
  );
}

function Search({ id }: { id: number }) {
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState('');
  const { data } = useApi<{ kind: string; title: string; snippet: string; link: string }[]>(ask && `/clubs/${id}/search?q=${encodeURIComponent(ask)}`);
  return <Panel title="Ask the records"><form role="search" onSubmit={(e) => { e.preventDefault(); setAsk(q.trim()); }}><Field label="What do you want to know?" value={q} set={setQ} minLength={2} required placeholder="What went wrong with the projector?" /><Acts><button className="btn go">Look it up</button></Acts></form>
    {ask && data && <div role="status">{data.length ? <Rows>{data.map((d, i) => <Row key={i} title={<Link href={d.link}>{d.title}</Link>} detail={<>{d.kind}. {d.snippet.split(/\[\[|\]\]/).map((s, k) => (k % 2 ? <mark key={k}>{s}</mark> : s))}</>} />)}</Rows> : <None>I couldn't find anything about that in the club's records.</None>}</div>}
    <small style={{ marginTop: 10 }}>These are the club's own words, with a link to where each came from. I don't make up answers.</small></Panel>;
}
