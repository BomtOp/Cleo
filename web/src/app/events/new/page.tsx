'use client';
import { plural, type Status } from '@cleo/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, fromLocal, More, None, Oops, Panel, Pick, Picks, toLocal, valid, Why } from '@/components/ui';
import { api, useAct, useApi, useMe } from '@/lib/data';

type Draft = { key: string; title: string; team: string; start: number; length: number; skill: string; people: number; criticality: string; kind: string; needs: string[]; prefers: string[] };
type Blueprint = { tasks: Draft[]; capacity: number; length_minutes: number; found: string[]; assumed: string[] };
type Runbook = { id: number; title: string; tasks: Draft[]; lessons: string; problems: string[] };
const offset = (m: number) => { const n = Math.abs(m); const t = n >= 1440 ? plural(Math.round(n / 1440), 'day') : n >= 90 ? `${+(n / 60).toFixed(1)} hours` : `${n} min`; return m === 0 ? 'At the start' : `${t} ${m < 0 ? 'before' : 'in'}`; };

function NewEvent() {
  const me = useMe();
  const clubs = me.data?.clubs.filter((c) => ['president', 'lead'].includes(c.role)) ?? [];
  const params = useSearchParams();
  const [club, setClub] = useState(Number(params.get('club')) || 0);
  const clubId = club || clubs[0]?.id;
  const books = useApi<Runbook[]>(clubId ? `/clubs/${clubId}/runbooks` : null);
  const start = new Date(Date.now() + 14 * 864e5);
  start.setHours(17, 0, 0, 0);
  const [f, setF] = useState({ name: '', summary: '', starts: toLocal(start), ends: toLocal(new Date(+start + 4 * 36e5)), capacity: '100' });
  const [from, setFrom] = useState<string>('brief');
  const [brief, setBrief] = useState('');
  const [plan, setPlan] = useState<Blueprint | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const { act, error, busy } = useAct();
  const router = useRouter();
  const wrong = {
    name: f.name.trim().length >= 3 ? '' : 'Give it a name of at least 3 letters.',
    starts: !valid(f.starts) ? 'Pick a day and time.' : +new Date(f.starts) < Date.now() ? "That's in the past." : '',
    ends: !valid(f.ends) ? 'Pick when it ends.' : f.ends <= f.starts ? 'It has to end after it starts.' : '',
    capacity: Number(f.capacity) >= 1 ? '' : 'At least one person.',
  };
  const show = (k: keyof typeof wrong) => (tried ? wrong[k] : '');
  const book = books.data?.find((b) => `book${b.id}` === from);
  const drafts = from === 'brief' ? plan?.tasks ?? [] : book?.tasks ?? [];
  const kept = drafts.filter((t) => !skip.includes(t.key));
  const tasks = kept.map((t) => ({ ...t, needs: t.needs.filter((k) => !skip.includes(k)), prefers: t.prefers.filter((k) => !skip.includes(k)) }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(wrong).some(Boolean)) return;
    act((key) => api.post('/events', { club_id: clubId, name: f.name.trim(), summary: f.summary, starts_at: fromLocal(f.starts), ends_at: fromLocal(f.ends), capacity: Number(f.capacity), tasks }, key),
      (r: { id: number }) => { localStorage.setItem('cleo.event', String(r.id)); router.push(`/events/${r.id}/plan`); });
  }
  const pole = (ok: boolean): Status => (ok ? 'ok' : 'time');
  return (
    <Screen title={f.name.trim() ? `Planning ${f.name.trim()}` : 'Plan an event'} needs={[me]}
      empty={me.data && !clubs.length && { title: 'You need a club first', say: 'Events belong to a club. Start one, or ask a club president to make you a lead.', action: <Btn go href="/clubs">See clubs</Btn> }}
      scene={<Bunting poles={[{ name: 'Name', is: pole(!wrong.name) }, { name: 'Time', is: pole(!wrong.starts && !wrong.ends) }, { name: 'Jobs', is: pole(!!kept.length || from === 'none') }, { name: 'Ready', is: pole(!Object.values(wrong).some(Boolean)) }]} />}>
      <form className="panel" onSubmit={save} noValidate>
        {clubs.length > 1 && <Field label="Which club?" value={clubId} set={(v) => setClub(Number(v))} options={clubs.map((c) => [c.id, c.name])} />}
        <Field label="What's it called?" value={f.name} set={(name) => setF({ ...f, name })} error={show('name')} maxLength={100} placeholder="Spark Night" />
        <div className="pair dates"><Field label="Starts" type="datetime-local" value={f.starts} set={(starts) => setF({ ...f, starts })} error={show('starts')} />
          <Field label="Ends" type="datetime-local" value={f.ends} set={(ends) => setF({ ...f, ends })} error={show('ends')} /></div>
        <Field label="How many people can come?" type="number" min={1} value={f.capacity} set={(capacity) => setF({ ...f, capacity })} error={show('capacity')} hint="Bigger events also need the campus office to agree." />
        <More label="Say more about it"><Field label="One line for the poster" area value={f.summary} set={(summary) => setF({ ...f, summary })} maxLength={1000} /></More>
        <Oops>{error}</Oops>
        <Acts><button className="btn go" aria-busy={busy}>{kept.length ? `Start with ${plural(kept.length, 'job')}` : 'Start planning'}</button></Acts>
      </form>
      <div className="stack">
        <Panel title="Start the plan from">
          <Picks>
            <Pick wide on={from === 'brief'} onClick={() => { setFrom('brief'); setSkip([]); }} note="Say what it is and get a first list of jobs">A few words</Pick>
            {books.data?.map((b) => <Pick key={b.id} wide on={from === `book${b.id}`} onClick={() => { setFrom(`book${b.id}`); setSkip([]); }} note={`${plural(b.tasks.length, 'job')} with real timings, and what went wrong`}>{b.title}</Pick>)}
            <Pick wide on={from === 'none'} onClick={() => { setFrom('none'); setSkip([]); }} note="Add jobs one at a time">An empty page</Pick>
          </Picks>
          {from === 'brief' && <div style={{ marginTop: 14 }}><Field label="What, where, how many people?" area value={brief} set={setBrief} maxLength={2000} placeholder="A 6 hour hackathon for 150 people with a keynote and lunch" />
            <Acts><Btn aria-busy={busy} disabled={brief.trim().length < 5} onClick={() => act(() => api.post<Blueprint>('/events/blueprint', { text: brief }), (b: Blueprint) => { setPlan(b); setSkip([]); setF((x) => ({ ...x, capacity: String(b.capacity), ends: toLocal(new Date(+new Date(x.starts) + b.length_minutes * 6e4)) })); })}>Draft the plan</Btn></Acts>
            <small style={{ marginTop: 10 }}>This looks for words it knows, like keynote or lunch. It isn't an AI model, and nothing is saved until you start.</small></div>}
          {book && (!!book.lessons || !!book.problems.length) && <Why items={[...(book.lessons ? [['ok', book.lessons] as ['ok', string]] : []), ...book.problems.map((p): ['bad', string] => ['bad', p])]} />}
        </Panel>
        {(from !== 'none') && (drafts.length || plan) ? <Panel title={drafts.length ? `${kept.length} jobs to start with` : 'Nothing matched'}>
          {from === 'brief' && plan && <Why items={[...plan.found.map((x): ['ok', string] => ['ok', x]), ...plan.assumed.map((x): ['time', string] => ['time', x])]} />}
          {drafts.length ? <Picks>{drafts.map((t) => <Pick key={t.key} wide on={!skip.includes(t.key)} onClick={() => setSkip(skip.includes(t.key) ? skip.filter((k) => k !== t.key) : [...skip, t.key])}
            note={`${offset(t.start)}, ${t.length} min. ${[t.team, t.skill && `needs ${t.skill.toLowerCase()}`, t.people > 1 && `${t.people} people`].filter(Boolean).join(', ')}`}>{t.title}</Pick>)}</Picks> : <None>Try words like talk, contest, music, food or photos.</None>}
        </Panel> : null}
      </div>
    </Screen>
  );
}
export default function Page() {
  return <Suspense><NewEvent /></Suspense>;
}
