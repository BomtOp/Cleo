'use client';
import { away, first, type Incident, plural, type RecoveryOption, status, time } from '@cleo/shared';
import { useState } from 'react';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, More, None, Oops, Panel, Pick, Picks, Row, Rows, Tag, TextLink, Why } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

const CLOSED = ['resolved', 'rejected', 'withdrawn', 'duplicate'];

export default function Problem() {
  const id = useId();
  const n = useId('incident');
  const event = useEvent(id);
  const read = useApi<Incident>(`/incidents/${n}`);
  useLive(id);
  const [pick, setPick] = useState<number | null>(null);
  const [no, setNo] = useState('');
  const [note, setNote] = useState('');
  const { act, error, busy } = useAct();
  const i = read.data;
  if (!i) return <Screen title="" event={event.data} needs={[read]}>{null}</Screen>;

  const closed = CLOSED.includes(i.status);
  const options = i.plans.filter((p) => p.status === 'awaiting_approval').sort((a, b) => a.rank - b.rank);
  // The changes are made at once, but the problem isn't over until whoever was asked says yes.
  const running = i.status === 'recovering' ? i.plans.find((p) => ['approved', 'completed'].includes(p.status)) : undefined;
  const used = i.plans.find((p) => p.status === 'completed');
  const turned = i.plans.filter((p) => ['rejected', 'failed'].includes(p.status));
  const chosen: RecoveryOption | undefined = options.find((p) => p.id === pick) ?? options[0];
  const hits = i.impacts.filter((x) => x.effect !== 'safe');
  const [, w] = status('incident', i.status);
  const title = closed ? (i.status === 'resolved' ? 'Sorted' : w) : running ? (running.waiting && running.people[0] ? `Waiting for ${first(running.people[0].name)}` : 'Fix under way') : options.length ? `${options.length === 1 ? 'One way' : `${options.length} ways`} out` : i.status === 'reported' ? 'Is this real?' : 'This needs a person';
  const post = (path: string, body: unknown, said: string) => act(() => api.post(path, body), () => { toast(said); setNo(''); setNote(''); setPick(null); });

  return (
    <Screen title={title} event={event.data ?? { id, name: i.event_name }} needs={[read]}
      scene={hits.length > 1 ? <Bunting poles={hits.slice(0, 5).map((x, k) => ({ name: x.title, is: closed ? 'ok' : k ? 'time' : 'bad' }))} slack={hits.map(() => (closed ? 0 : running ? 16 : 40))} /> : undefined}>
      <Panel>
        <p className="big">{i.title}.</p>
        <p>{i.description}</p>
        <small style={{ marginTop: 6 }}>{i.reporter} said so {away(i.created_at)}. {i.owner && `${i.owner} is looking after it. `}{i.is_simulation && 'This is practice.'}</small>
        <Oops>{error}</Oops>

        {i.status === 'reported' && (i.can_manage ? <Acts><Btn small aria-busy={busy} onClick={() => post(`/incidents/${n}/close`, { how: 'rejected', note: 'Not a real problem' }, 'Closed')}>It isn't</Btn><Btn go aria-busy={busy} onClick={() => post(`/incidents/${n}/confirm`, undefined, "Confirmed. Here's what it hits")}>Yes, find a fix</Btn></Acts>
          : <p className="oops">An organiser will look at it now.</p>)}

        {!closed && !!options.length && <>
          <Picks>{options.map((p, k) => <Pick key={p.id} wide on={chosen?.id === p.id} onClick={() => setPick(p.id)} note={p.reasons[0]} end={k ? undefined : <span className="tag">Best</span>}>{p.title}</Pick>)}</Picks>
          {chosen && <Why items={[...chosen.reasons.map((r): ['ok', string] => ['ok', r]), ...chosen.tradeoffs.map((r): ['time', string] => ['time', r])]} />}
          {i.can_approve && chosen ? (no ? <><Field label="Why won't it work?" value={note} set={setNote} maxLength={300} /><Acts><Btn small onClick={() => setNo('')}>Back</Btn><Btn aria-busy={busy} disabled={!note.trim()} onClick={() => post(`/recovery/${chosen.id}/decide`, { approve: false, note }, 'Taken off the list')}>Rule it out</Btn></Acts></>
            : <Acts><Btn small onClick={() => setNo('no')}>Rule it out</Btn><Btn go aria-busy={busy} onClick={() => post(`/recovery/${chosen.id}/decide`, { approve: true }, chosen.people[0] ? `${first(chosen.people[0].name)} has been asked` : 'Done. Everyone it affects has been told')}>Use this fix</Btn></Acts>)
            : <p className="oops">The event lead has to choose. Nothing changes until they do.</p>}
        </>}

        {!closed && running && <><p className="big" style={{ marginTop: 12 }}>{running.title}.</p><small>{running.decided_by} approved it. {running.waiting ? "It isn't fixed until they say yes. If they don't answer in time, the other options come back." : 'The last steps are being done.'}</small></>}
        {!closed && !running && !options.length && i.status !== 'reported' && <><None>I couldn't find a fix that keeps every rule. Sort it out by hand, then write down what you did.</None></>}
        {closed && <>{used && <Why items={[['ok', `${used.title}. ${used.decided_by ?? 'Cleo'} approved it`]]} />}{i.resolved_at && <p>Closed {away(i.resolved_at)}.</p>}<Acts><Btn go href={`/events/${id}`}>Back to the quad</Btn></Acts></>}

        {!closed && i.can_manage && i.status !== 'reported' && <More label="Other ways to handle it">
          {!running && <Acts><Btn aria-busy={busy} onClick={() => post(`/incidents/${n}/refresh`, undefined, 'Looked again')}>Look for options again</Btn></Acts>}
          <Field label="What did you do about it?" value={note} set={setNote} maxLength={300} />
          <Acts><Btn aria-busy={busy} disabled={note.trim().length < 3} onClick={() => post(`/incidents/${n}/close`, { how: 'resolved', note }, 'Closed')}>I fixed it myself</Btn></Acts></More>}
      </Panel>
      <div className="stack">
        <Panel title={closed ? 'What it held up' : 'What it holds up'}>{hits.length ? <Rows>{hits.map((x) => <Row key={x.task_id} title={x.title} detail={closed ? undefined : x.reason} end={<Tag is={closed ? 'ok' : x.effect === 'blocked' ? 'bad' : 'time'}>{closed ? 'Clear' : x.effect === 'blocked' ? 'Stuck' : 'At risk'}</Tag>} />)}</Rows> : <None>No jobs are affected.</None>}
          {!!i.sessions.length && !closed && <Why items={i.sessions.map((x) => ['time', `${x.title} is due at ${time(x.starts_at)}`])} />}</Panel>
        <Panel title="So far">
          <Rows>{i.history.map((h) => <Row key={h.id} lead={<time>{time(h.at)}</time>} title={h.summary} />)}</Rows>
          {!!turned.length && <More label={`${plural(turned.length, 'option')} ruled out`}><Rows>{turned.map((p) => <Row key={p.id} title={p.title} detail={p.note} />)}</Rows></More>}
          <TextLink href={`/events/${id}/incidents`}>Every problem</TextLink>
        </Panel>
      </div>
    </Screen>
  );
}
