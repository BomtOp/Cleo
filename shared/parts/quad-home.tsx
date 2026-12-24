'use client';
import { type Alert, away, type Candidates, type Choice, type Crew, first, gapTask, type Incident, type Message, type Overview, type Plan, quad, type QuadView, type RunItem, time, timeFull, worstIncident } from '@cleo/shared';
import { useEffect, useMemo, useState } from 'react';
import { Alarms } from '@/components/fun';
import { QuadFrame } from '@/components/quad-frame';
import { Acts, Big, Btn, Face, Mark, More, None, Oops, P, Panel, Row, Rows, Stack, Tag, TextLink, Time, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useLive } from '@/lib/data';

/** The home screen of an event: what's wrong, who can fix it, and what's next. */
export function QuadHome({ id }: { id: number }) {
  const o = useApi<Overview>(`/events/${id}/overview`);
  const manage = ['lead', 'organiser'].includes(o.data?.event.my_role ?? '');
  const plan = useApi<Plan>(`/events/${id}/plan`);
  const crew = useApi<Crew>(`/events/${id}/crew`);
  const items = useApi<RunItem[]>(`/events/${id}/schedule`);
  const looks = useApi(`/looks`); // so people are drawn right the first time
  const incidentId = o.data && worstIncident(o.data);
  const incident = useApi<Incident>(incidentId ? `/incidents/${incidentId}` : null);
  const active = o.data && !['draft', 'closed', 'cancelled'].includes(o.data.event.status);
  const gap = active && plan.data && !incidentId ? gapTask(plan.data, o.data!.now) : undefined;
  const askFor = incident.data?.impacts[0]?.task_id ?? gap?.id;
  const can = useApi<Candidates>(manage && askFor ? `/events/${id}/tasks/${askFor}/candidates` : null);
  const chat = useApi<Message[]>(`/events/${id}/chat`, 10000);
  const alerts = useApi<Alert[]>(`/events/${id}/alerts`);
  const lastSaid = (chat.data ?? []).slice(-2);
  useLive(id);

  const [picked, setPicked] = useState<string | null>(null);
  const { act, error, busy, clear } = useAct();
  const reads = [o, plan, crew, items, looks, ...(incidentId ? [incident] : [])];
  const failed = reads.find((r) => r.error && !r.data)?.error;
  const offline = reads.some((r) => r.error?.offline);
  const ready = reads.every((r) => r.data);
  const q = useMemo(() => (ready ? quad(o.data!, plan.data!, crew.data!, items.data!, incident.data, can.data) : null), [ready, o.data, plan.data, crew.data, items.data, incident.data, can.data]);
  const none = !!plan.data && !plan.data.tasks.length;
  const choice = q?.choices.find((c) => c.key === picked);
  const state: QuadView['state'] = failed || (offline && !q) ? 'error' : !q ? 'load' : none ? 'empty' : offline ? 'error' : choice && q.mode === 'trouble' ? 'ask' : q.mode;

  const view = useMemo<QuadView>(() => ({ state, posts: q?.posts ?? [], gap: q?.gap ?? null, choices: manage ? q?.choices ?? [] : [], picked: choice?.person ? choice.key : null, asked: q?.asked }), [q, state, choice, manage]);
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
    <QuadFrame view={view} event={e} title={failed && !failed.offline ? 'That went wrong' : head} pick={(k) => { clear(); setPicked(k); }} home={() => setPicked(null)}
      says={state === 'error' ? <><Big>{failed && !failed.offline ? failed.message : `${o.data ? `This is how things stood at ${timeFull(o.data.now)}. ` : ''}Call people directly for anything urgent.`}</Big><Acts><Btn go onClick={() => reads.forEach((r) => r.mutate())}>Try again</Btn></Acts></>
            : state === 'load' ? <Big>Checking who's where.</Big>
            : state === 'empty' ? <><Big>Nothing is planned yet. Add the first job and I'll tell you who you still need.</Big>{manage && <Acts><Btn go href={`/events/${id}/plan`}>Add the first job</Btn></Acts>}</>
            : choice ? <><Big>{choice.title}</Big><Why items={choice.why} /><Oops>{error}</Oops><Acts><Btn small onClick={() => setPicked(null)}>Not yet</Btn><Btn go busy={busy} onClick={() => approve(choice)}>{choice.person ? `Yes, ask ${first(choice.person.name)}` : 'Yes, do it'}</Btn></Acts></>
            : <><Big>{q!.say}</Big>
              {q!.mode === 'trouble' && <><Oops>{error}</Oops>
                <Acts>
                  {best && mayFix ? <Btn go onClick={() => setPicked(best.key)}>{best.person ? `Send ${first(best.person.name)}` : best.title}</Btn>
                    : <Btn go href={q!.incidentId ? `/events/${id}/incidents/${q!.incidentId}` : `/events/${id}/crew`}>{q!.incidentId ? 'See the problem' : 'Open crew'}</Btn>}
                </Acts>
                {best && q!.incidentId && <TextLink href={`/events/${id}/incidents/${q!.incidentId}`}>Compare every option</TextLink>}</>}
              {q!.mode === 'waiting' && o.data!.chaos && askedShift && <P><TextLink href={askedShift.share_path!}>Practice event: answer as {first(q!.asked!.name)}</TextLink></P>}
              {q!.mode === 'set' && ['draft', 'proposed'].includes(e!.status) && <Acts><Btn go href={`/events/${id}/${e!.status === 'draft' ? 'plan' : 'team'}`}>{e!.status === 'draft' ? 'Open the plan' : 'See who decides'}</Btn></Acts>}
              {q!.mode === 'set' && ['wrap_up', 'closed'].includes(e!.status) && <Acts><Btn go href={`/events/${id}/notes`}>Open the history</Btn></Acts>}
            </>}>
      {q && !none && <Stack>
          <Alarms list={alerts.data} />
          <Panel title="Crew chat">{lastSaid.length ? <Rows>{lastSaid.map((m) => <Row key={m.id} lead={<Face id={m.user.id} />} title={first(m.user.name)} detail={m.text} />)}</Rows> : <None>Nobody has said anything yet.</None>}
            <Acts><Btn href={`/events/${id}/chat`}>Open the chat</Btn>{manage && <Btn href={`/events/${id}/alerts`}>Tell everyone</Btn>}</Acts></Panel>
          <Panel title="Next up">{q.rows.length ? <Rows>{q.rows.map((r) => <Row key={r.key} lead={<Time>{time(r.at)}</Time>} title={r.title} detail={r.who} end={<Tag is={r.status}>{r.word}</Tag>} />)}</Rows> : <None>Nothing left on the list.</None>}</Panel>
          <Ready o={o.data!} />
          <Panel title="Just happened"><Rows>{o.data!.feed.slice(0, 5).map((f) => <Row key={f.id} title={f.summary} detail={`${f.actor}, ${away(f.at)}`} />)}</Rows><TextLink href={`/events/${id}/notes`}>Replay it all</TextLink></Panel>
      </Stack>}
    </QuadFrame>
  );
}

/** The readiness score is only useful with its reasons, so they always come together. */
function Ready({ o }: { o: Overview }) {
  const { score, open, passed } = o.readiness;
  return (
    <Panel title={`${score}% ready`}>
      <P>{o.crew.confirmed} of {o.crew.needed} places filled, {o.crew.checked_in} here now.</P>
      {open.length ? <Rows>{open.slice(0, 6).map((c, i) => <Row key={i} lead={<Mark is={c.weight >= 6 ? 'bad' : 'time'} />} title={c.text} end={<TextLink href={c.link}>Fix</TextLink>} />)}</Rows> : <None>Nothing is holding you up.</None>}
      <More label={`${passed.length} checks passed`}><Rows>{passed.map((c, i) => <Row key={i} lead={<Mark is="ok" />} title={c.text} />)}</Rows></More>
    </Panel>
  );
}
