'use client';
import { type Candidates, type Choice, type Crew, type Incident, INK, type Overview, type Plan, quad, type RunItem, time, timeFull, away, worstIncident, gapTask, first } from '@cleo/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, toast, useAct, useApi, useLive } from '@/lib/data';
import { QuadWorld, type View } from './quad-world';
import { Bar, Dock } from './screen';
import { Acts, Btn, Mark, Oops, Row, Rows, Tag, TextLink, Why } from './ui';

const Tail = () => <svg className="tail" viewBox="0 0 34 24" aria-hidden><path d="M3 24L15 3l16 21" fill="#fff" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" /></svg>;

/** The home screen of an event: what's wrong, who can fix it, and what's next. */
export function QuadHome({ id }: { id: number }) {
  const o = useApi<Overview>(`/events/${id}/overview`);
  const manage = ['lead', 'organiser'].includes(o.data?.event.my_role ?? '');
  const plan = useApi<Plan>(`/events/${id}/plan`);
  const crew = useApi<Crew>(`/events/${id}/crew`);
  const items = useApi<RunItem[]>(`/events/${id}/schedule`);
  const incidentId = o.data && worstIncident(o.data);
  const incident = useApi<Incident>(incidentId ? `/incidents/${incidentId}` : null);
  const active = o.data && !['draft', 'closed', 'cancelled'].includes(o.data.event.status);
  const gap = active && plan.data && !incidentId ? gapTask(plan.data, o.data!.now) : undefined;
  const askFor = incident.data?.impacts[0]?.task_id ?? gap?.id;
  const can = useApi<Candidates>(manage && askFor ? `/events/${id}/tasks/${askFor}/candidates` : null);
  useLive(id);

  const [picked, setPicked] = useState<string | null>(null);
  const { act, error, busy, clear } = useAct();
  const router = useRouter();
  const reads = [o, plan, crew, items, ...(incidentId ? [incident] : [])];
  const failed = reads.find((r) => r.error && !r.data)?.error;
  const offline = reads.some((r) => r.error?.offline);
  const ready = reads.every((r) => r.data);
  const q = useMemo(() => (ready ? quad(o.data!, plan.data!, crew.data!, items.data!, incident.data, can.data) : null), [ready, o.data, plan.data, crew.data, items.data, incident.data, can.data]);
  const none = !!plan.data && !plan.data.tasks.length;
  const choice = q?.choices.find((c) => c.key === picked);
  const state: View['state'] = failed || (offline && !q) ? 'error' : !q ? 'load' : none ? 'empty' : offline ? 'error' : choice && q.mode === 'trouble' ? 'ask' : q.mode;

  const box = useRef<HTMLElement>(null);
  const world = useRef<QuadWorld>(undefined);
  useEffect(() => {
    world.current = new QuadWorld(box.current!, { pick: (k) => { clear(); setPicked(k); }, home: () => setPicked(null) });
    return () => world.current?.destroy();
  }, [clear]);
  useEffect(() => {
    world.current?.show({ state, posts: q?.posts ?? [], gap: q?.gap ?? null, choices: manage ? q?.choices ?? [] : [], picked: choice?.person ? choice.key : null, asked: q?.asked });
  }, [q, state, choice, manage]);
  useEffect(() => { if (q && picked && !q.choices.some((c) => c.key === picked)) setPicked(null); }, [q, picked]);

  const best = q?.choices.find((c) => c.fit === 'yes');
  const approve = (c: Choice) => act((key) => (c.planId ? api.post(`/recovery/${c.planId}/decide`, { approve: true }) : api.post(`/events/${id}/tasks/${c.offer!.taskId}/offers`, { user_id: c.offer!.userId }, key)),
    () => { setPicked(null); toast(c.person ? `${first(c.person.name)} has been asked` : 'Done. Everyone it affects has been told'); });
  const mayFix = !!q && (q.incidentId ? incident.data!.can_approve : manage);
  const askedShift = q?.asked && crew.data?.assignments.find((a) => a.user_id === q.asked!.id && a.status === 'offered' && a.share_path);

  const head = state === 'error' ? "You're offline" : state === 'load' ? 'Walking you over' : state === 'empty' ? 'An empty quad'
    : choice ? (choice.person ? `${first(choice.person.name)} on ${q!.posts[q!.gap ?? 0]?.name}?` : 'Do this?') : q!.headline;
  const e = o.data?.event;
  return (
    <div className="home">
      <section ref={box} className="scene" aria-label="The quad" data-s="load">
        <div className="bar-over"><div className="wrap"><Bar event={e} /><h1 aria-live="polite">{failed && !failed.offline ? 'That went wrong' : head}</h1></div></div>
      </section>
      <main className="wrap home-main">
        <section className="panel cleo-says" aria-label="Cleo says"><Tail />
          {state === 'error' ? <><p className="big">{failed && !failed.offline ? failed.message : `${o.data ? `This is how things stood at ${timeFull(o.data.now)}. ` : ''}Call people directly for anything urgent.`}</p><Acts><Btn go onClick={() => reads.forEach((r) => r.mutate())}>Try again</Btn></Acts></>
            : state === 'load' ? <p className="big">Checking who's where.</p>
            : state === 'empty' ? <><p className="big">Nothing is planned yet. Add the first job and I'll tell you who you still need.</p>{manage && <Acts><Btn go href={`/events/${id}/plan`}>Add the first job</Btn></Acts>}</>
            : choice ? <><p className="big">{choice.title}</p><Why items={choice.why} /><Oops>{error}</Oops><Acts><Btn small onClick={() => setPicked(null)}>Not yet</Btn><Btn go aria-busy={busy} onClick={() => approve(choice)}>{choice.person ? `Yes, ask ${first(choice.person.name)}` : 'Yes, do it'}</Btn></Acts></>
            : <><p className="big">{q!.say}</p>
              {q!.mode === 'trouble' && <><Oops>{error}</Oops>
                <Acts>
                  {best && mayFix ? <Btn go onClick={() => setPicked(best.key)}>{best.person ? `Send ${first(best.person.name)}` : best.title}</Btn>
                    : <Btn go href={q!.incidentId ? `/events/${id}/incidents/${q!.incidentId}` : `/events/${id}/crew`}>{q!.incidentId ? 'See the problem' : 'Open crew'}</Btn>}
                </Acts>
                {best && q!.incidentId && <TextLink href={`/events/${id}/incidents/${q!.incidentId}`}>Compare every option</TextLink>}</>}
              {q!.mode === 'waiting' && o.data!.chaos && askedShift && <p><TextLink href={askedShift.share_path!}>Practice event: answer as {first(q!.asked!.name)}</TextLink></p>}
              {q!.mode === 'set' && ['draft', 'proposed'].includes(e!.status) && <Acts><Btn go href={`/events/${id}/${e!.status === 'draft' ? 'plan' : 'team'}`}>{e!.status === 'draft' ? 'Open the plan' : 'See who decides'}</Btn></Acts>}
              {q!.mode === 'set' && ['wrap_up', 'closed'].includes(e!.status) && <Acts><Btn go href={`/events/${id}/notes`}>Open notes</Btn></Acts>}
            </>}
        </section>
        {q && !none && <div className="stack">
          <section className="panel"><h2>Next up</h2>{q.rows.length ? <Rows>{q.rows.map((r) => <Row key={r.key} lead={<time>{time(r.at)}</time>} title={r.title} detail={r.who} end={<Tag is={r.status}>{r.word}</Tag>} />)}</Rows> : <p className="none">Nothing left on the list.</p>}</section>
          <Ready o={o.data!} />
          <section className="panel"><h2>Just happened</h2><Rows>{o.data!.feed.slice(0, 5).map((f) => <Row key={f.id} title={f.summary} detail={`${f.actor}, ${away(f.at)}`} />)}</Rows><TextLink href={`/events/${id}/notes`}>Replay it all</TextLink></section>
        </div>}
      </main>
      <Dock />
    </div>
  );
}

/** The readiness score is only useful with its reasons, so they always come together. */
function Ready({ o }: { o: Overview }) {
  const { score, open, passed } = o.readiness;
  return (
    <section className="panel"><h2>{score}% ready</h2>
      <p>{o.crew.confirmed} of {o.crew.needed} places filled, {o.crew.checked_in} here now.</p>
      {open.length ? <Rows>{open.slice(0, 6).map((c, i) => <Row key={i} lead={<Mark is={c.weight >= 6 ? 'bad' : 'time'} />} title={c.text} end={<TextLink href={c.link}>Fix</TextLink>} />)}</Rows> : <p className="none">Nothing is holding you up.</p>}
      <details className="more"><summary>{passed.length} checks passed</summary><Rows>{passed.map((c, i) => <Row key={i} lead={<Mark is="ok" />} title={c.text} />)}</Rows></details>
    </section>
  );
}
