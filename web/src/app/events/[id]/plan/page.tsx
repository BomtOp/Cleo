'use client';
import { minutes, type Plan, plural, status, type Task, time, timeFull, waitsOn, when } from '@cleo/shared';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bunting } from '@/components/bunting';
import type { Glow } from '@/components/plan-graph';
import { Screen } from '@/components/screen';
import { TaskForm } from '@/components/task-form';
import { Acts, Btn, Field, More, None, Oops, Panel, Pick, Picks, Row, Rows, Tag, TextBtn, Why } from '@/components/ui';
import { api, refresh, toast, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';
import { clamp, drag, rub, Spring } from '@/lib/spring';

const PlanGraph = dynamic(() => import('@/components/plan-graph'), { ssr: false, loading: () => <div className="graph" /> });
const DONE = ['completed', 'waived', 'cancelled'];
const ms = (t: string) => +new Date(t);

/** If some jobs start later, push whatever waits on them, but only as far as it has to go. */
function shifted(plan: Plan, off: Record<number, number>): Record<number, number> {
  const out: Record<number, number> = {};
  const end = (t: Task) => ms(t.ends_at) + (out[t.id] ?? 0) * 6e4;
  for (const [id, m] of Object.entries(off)) if (m) out[Number(id)] = m;
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  for (let pass = 0; pass < plan.tasks.length; pass++) {
    let changed = false;
    for (const l of plan.links.filter((l) => l.kind === 'hard')) {
      const [a, b] = [byId.get(l.before)!, byId.get(l.after)!];
      if (!out[a.id] || DONE.includes(b.status)) continue;
      const need = Math.ceil((end(a) - ms(b.starts_at)) / 6e4);
      if (need > (out[b.id] ?? 0)) { out[b.id] = need; changed = true; }
    }
    if (!changed) break;
  }
  return out;
}

export default function PlanPage() {
  const id = useId();
  const event = useEvent(id);
  const plan = useApi<Plan>(`/events/${id}/plan`);
  useLive(id);
  const [view, setView] = useState<'times' | 'map'>('times');
  const [chosen, setChosen] = useState<number | null>(null);
  const [off, setOff] = useState<Record<number, number>>({});
  const [glow, setGlow] = useState<Glow>({});
  const { act, error, busy } = useAct();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const p = plan.data;
  const moves = useMemo(() => (p ? shifted(p, off) : {}), [p, off]);
  const moved = Object.keys(moves).map(Number);
  const open = p?.tasks.filter((t) => !DONE.includes(t.status)) ?? [];
  const over = p?.tasks.filter((t) => DONE.includes(t.status)) ?? [];
  const task = p?.tasks.find((t) => t.id === chosen);
  const start = Math.min(...open.map((t) => ms(t.starts_at)), ...(open.length ? [] : [0]));
  const range = Math.max(60, (Math.max(...open.map((t) => ms(t.ends_at) + (moves[t.id] ?? 0) * 6e4), start) - start) / 6e4);

  const save = () => act(async () => {
    // Last job first, so nothing is ever saved starting before the job it waits for has moved.
    for (const i of moved.sort((a, b) => ms(p!.tasks.find((t) => t.id === b)!.starts_at) - ms(p!.tasks.find((t) => t.id === a)!.starts_at))) {
      const t = p!.tasks.find((x) => x.id === i)!;
      const move = (iso: string) => new Date(ms(iso) + moves[i] * 6e4).toISOString();
      await api.put(`/events/${id}/tasks/${i}`, { ...t, starts_at: move(t.starts_at), ends_at: move(t.ends_at), version: t.version });
    }
  }, () => { setOff({}); toast('New times are out'); });

  const stuck = open.filter((t) => t.status === 'blocked').length;
  const title = moved.length ? `${plural(moved.length, 'job moves', 'jobs move')}` : stuck ? `${plural(stuck, 'job is', 'jobs are')} stuck` : open.length ? `${plural(open.length, 'job')} to go` : p?.tasks.length ? 'Every job is done' : 'The plan';
  const chain = (p?.critical_path.length ? p.critical_path.map((i) => p.tasks.find((t) => t.id === i)!) : open).slice(0, 6);
  const locked = ['closed', 'cancelled'].includes(event.data?.status ?? '');
  return (
    <Screen wide title={title} event={event.data} needs={[event, plan]}
      scene={chain.length ? <Bunting poles={chain.map((t) => ({ name: t.title.split(' ').slice(0, 2).join(' '), is: moves[t.id] ? 'bad' : status('task', t.status)[0] }))} slack={chain.slice(1).map((t) => moves[t.id] ?? 18)} /> : undefined}>
      <Panel>
        <div className="tabs" style={{ marginBottom: 12 }}>
          <button className="chip" aria-pressed={view === 'times'} onClick={() => setView('times')}>By time</button><button className="chip" aria-pressed={view === 'map'} onClick={() => setView('map')}>What waits on what</button>
        </div>
        {!p?.tasks.length ? <None>No jobs yet. Add the first thing that has to happen, then say what waits on it.</None>
          : view === 'map' ? <><PlanGraph plan={p} chosen={chosen} choose={setChosen} glow={glow} /><small style={{ marginTop: 8 }}>Thick lines are the longest chain: a delay there delays everything after it. Dashed lines are nice to have, not a must.</small></>
          : open.map((t) => <JobBar key={t.id} t={t} start={start} range={range} move={moves[t.id] ?? 0} can={manage && !locked} on={chosen === t.id} choose={() => setChosen(t.id)} set={(m) => setOff((o) => ({ ...o, [t.id]: m }))} />)}
        {view === 'times' && !!over.length && <More label={`${over.length} finished`}><Rows>{over.map((t) => <Row key={t.id} lead={<time>{time(t.starts_at)}</time>} title={<button onClick={() => setChosen(t.id)}><b>{t.title}</b></button>} detail={t.team} end={<Tag is={status('task', t.status)[0]}>{status('task', t.status)[1]}</Tag>} />)}</Rows></More>}
      </Panel>
      <div className="stack side">
        {!!moved.length && <Panel><p className="big">Nothing changes until you save. Everyone on a moved job gets a message.</p>
          <Why items={moved.map((i) => { const t = p!.tasks.find((x) => x.id === i)!; return [off[i] ? 'time' : 'bad', `${t.title} at ${time(new Date(ms(t.starts_at) + moves[i] * 6e4))}, was ${time(t.starts_at)}`]; })} />
          <Oops>{error}</Oops><Acts><Btn small onClick={() => setOff({})}>Put it back</Btn><Btn go aria-busy={busy} onClick={save}>Save new times</Btn></Acts></Panel>}
        {task ? <Job key={task.id} id={id} t={task} plan={p!} manage={manage && !locked} role={event.data!.my_role} close={() => { setChosen(null); setGlow({}); }} glow={(g) => { setGlow(g); if (Object.keys(g).length) setView('map'); }} />
          : !moved.length && <Panel><p className="big">{open.length ? 'Slide a job to see what else has to move, or open one to change it.' : 'Add a job to get started.'}</p></Panel>}
        {manage && !locked && <Panel><More label="Add a job"><TaskForm id={id} plan={p!} at={open.at(-1)?.ends_at ?? event.data!.starts_at} /></More>
          <More label="Add a team"><NewTeam id={id} /></More></Panel>}
      </div>
    </Screen>
  );
}

function JobBar({ t, start, range, move, can, on, choose, set }: { t: Task; start: number; range: number; move: number; can: boolean; on: boolean; choose: () => void; set: (m: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(undefined);
  const held = useRef(false);
  const latest = useRef({ set, move, choose });
  latest.current = { set, move, choose };
  const base = (ms(t.starts_at) - start) / 6e4;
  const width = minutes(t.starts_at, t.ends_at);
  const canMove = can && ['draft', 'ready', 'assigned', 'accepted', 'blocked', 'reopened'].includes(t.status);
  const [s, w] = status('task', t.status);
  useEffect(() => {
    const el = bar.current!;
    const px = (m: number) => (m / range) * el.parentElement!.clientWidth;
    const sp = (spring.current = new Spring(px(base + latest.current.move), (x) => { el.style.transform = `translateX(${x}px)`; }, 'move'));
    sp.set(sp.x);
    const resize = () => sp.set(px(base + latest.current.move));
    addEventListener('resize', resize);
    let from = 0;
    const stop = canMove ? drag(el, {
      sideways: true,
      start: () => { from = sp.x; sp.hold(); },
      move: (dx) => {
        held.current = true;
        const full = el.parentElement!.clientWidth;
        const hi = full - el.offsetWidth;
        let x = from + dx;
        if (x < 0) x = rub(x, 60);
        if (x > hi) x = hi + rub(x - hi, 60);
        sp.set(x);
        latest.current.set(clamp(Math.round(((x / full) * range - base) / 5) * 5, -base, range));
      },
      end: (v) => { held.current = false; sp.to(px(base + latest.current.move), v); },
      tap: () => latest.current.choose(),
    }) : undefined;
    return () => { stop?.(); sp.hold(); removeEventListener('resize', resize); };
  }, [base, range, canMove]);
  useEffect(() => { if (!held.current) spring.current?.to(((base + move) / range) * bar.current!.parentElement!.clientWidth); }, [move, base, range]);
  const now = (Date.now() - start) / 6e4;
  const at = new Date(ms(t.starts_at) + move * 6e4);
  return (
    <div className="job">
      <div className="hd"><time>{time(at)}</time><span className="sub"><button onClick={choose} aria-expanded={on}><b style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>{t.title}</b></button>
        <small>{[t.team, t.people_needed ? `${t.people_yes} of ${t.people_needed} people` : 'Milestone'].filter(Boolean).join(', ')}</small></span>
        <span className="st"><Tag is={move ? (move > 0 ? 'bad' : 'ok') : s}>{move ? `${Math.abs(move)} min ${move > 0 ? 'later' : 'earlier'}` : w}</Tag></span></div>
      <div className="track">
        {!!move && <span className="was" style={{ left: `${(base / range) * 100}%`, width: `${(width / range) * 100}%` }} />}
        <div ref={bar} className="blk" style={{ width: `max(14px,${(width / range) * 100}%)` }} {...(canMove ? { tabIndex: 0, role: 'slider' } : { 'aria-disabled': true })} aria-label={`${t.title} start time`} aria-valuenow={move} aria-valuetext={timeFull(at)}
          onKeyDown={(e) => { const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]; if (d && canMove) { e.preventDefault(); set(Math.max(-base, move + d)); } }}><i className={move > 0 ? 'bad' : s === 'ok' ? 'ok' : s === 'bad' ? 'bad' : ''} /></div>
        {now > 0 && now < range && <span className="now" style={{ left: `${(now / range) * 100}%` }} title="Now" />}
      </div>
    </div>
  );
}

type Hit = { task_id: number; title: string; effect: 'blocked' | 'at_risk' | 'safe'; reason: string };
function Job({ id, t, plan, manage, role, close, glow }: { id: number; t: Task; plan: Plan; manage: boolean; role: string; close: () => void; glow: (g: Glow) => void }) {
  const { act, error, busy } = useAct();
  const [why, setWhy] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const before = plan.links.filter((l) => l.after === t.id);
  const after = waitsOn(plan, t.id);
  const name = (i: number) => plan.tasks.find((x) => x.id === i)?.title ?? '';
  const [link, setLink] = useState({ task: '', kind: 'hard' });
  const to = (status: string, said: string) => act((key) => api.post(`/events/${id}/tasks/${t.id}/status`, { to: status, reason: why }, key), said);
  const ask = (delay?: number) => act(() => api.post<Hit[]>(`/events/${id}/what-if`, { task_id: t.id, delay_minutes: delay ?? null }), (r: Hit[]) => {
    setHits(r.filter((x) => x.task_id !== t.id && x.effect !== 'safe'));
    glow(Object.fromEntries(r.filter((x) => x.effect !== 'safe').map((x) => [x.task_id, x.effect === 'blocked' ? 'bad' : 'risk'])));
  });
  const [s, w] = status('task', t.status);
  const ready = before.filter((l) => l.kind === 'hard').every((l) => ['completed', 'waived'].includes(plan.tasks.find((x) => x.id === l.before)!.status));
  const work = role !== 'faculty';
  return (
    <Panel title={t.title}>
      <p>{when(t.starts_at)} to {timeFull(t.ends_at)}. {t.description}</p>
      <Why items={[[s, w + (t.blocked_reason ? `: ${t.blocked_reason}` : '')], ...(t.people_needed ? [[t.people_yes >= t.people_needed ? 'ok' : 'time', `${t.people_yes} of ${plural(t.people_needed, 'person', 'people')}${t.skill ? `, needs ${t.skill.toLowerCase()}` : ''}`] as ['ok' | 'time', string]] : []),
        ...before.map((l): ['ok' | 'time', string] => [['completed', 'waived'].includes(plan.tasks.find((x) => x.id === l.before)!.status) ? 'ok' : 'time', `${l.kind === 'hard' ? 'Waits for' : 'Better after'} “${name(l.before)}”`]),
        ...(after.length ? [['time', `${plural(after.length, 'job waits', 'jobs wait')} on this`] as ['time', string]] : [])]} />
      {work && <>
        {!DONE.includes(t.status) && <More label="Something's off"><Field label="What happened?" value={why} set={setWhy} maxLength={300} />
          <Acts><Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('blocked', 'Marked as stuck')}>It's stuck</Btn>{manage && <Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('waived', 'Skipped')}>Skip it</Btn>}{manage && <Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('cancelled', 'Cancelled')}>Cancel it</Btn>}</Acts>
          {manage && !ready && <Acts><Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('in_progress', 'Started early, on the record')}>Start before the others finish</Btn></Acts>}</More>}
        {DONE.includes(t.status) && manage && <More label="Open it again"><Field label="Why?" value={why} set={setWhy} maxLength={300} /><Acts><Btn aria-busy={busy} disabled={!why.trim()} onClick={() => to('reopened', 'Open again')}>Reopen</Btn></Acts></More>}
      </>}
      <More label="What if this goes wrong?"><Picks><Pick on={false} onClick={() => ask(30)}>30 min late</Pick><Pick on={false} onClick={() => ask()}>Never happens</Pick></Picks>
        {hits && (hits.length ? <Why items={hits.map((h) => [h.effect === 'blocked' ? 'bad' : 'time', <span key={h.task_id}><b>{h.title}.</b> {h.reason}</span>])} /> : <p className="oops">Nothing else would be hit.</p>)}<small style={{ marginTop: 8 }}>This only looks ahead. Nothing is saved.</small></More>
      {manage && <><More label="Change it"><TaskForm id={id} plan={plan} t={t} /></More>
        <More label="What it waits for">
          {!!before.length && <Rows>{before.map((l) => <Row key={l.before} title={name(l.before)} detail={l.kind === 'hard' ? 'Must finish first' : 'Better if it finishes first'} end={<TextBtn onClick={() => act(() => api.del(`/events/${id}/links/${l.before}/${t.id}`), 'Unlinked')}>Remove</TextBtn>} />)}</Rows>}
          <Field label="Wait for" value={link.task} set={(task) => setLink({ ...link, task })} options={[['', 'Pick a job'], ...plan.tasks.filter((x) => x.id !== t.id && !before.some((l) => l.before === x.id) && x.status !== 'cancelled').map((x): [number, string] => [x.id, x.title])]} />
          <Picks><Pick on={link.kind === 'hard'} onClick={() => setLink({ ...link, kind: 'hard' })}>Must finish first</Pick><Pick on={link.kind === 'soft'} onClick={() => setLink({ ...link, kind: 'soft' })}>Nice if it does</Pick></Picks>
          <Acts><Btn aria-busy={busy} disabled={!link.task} onClick={() => act(() => api.post(`/events/${id}/links`, { before: Number(link.task), after: t.id, kind: link.kind }), () => { setLink({ ...link, task: '' }); refresh(); })}>Link them</Btn></Acts></More></>}
      <Oops>{error}</Oops>
      <Acts><Btn small onClick={close}>Close</Btn>
        {work && t.status === 'in_progress' ? <Btn go aria-busy={busy} onClick={() => to('completed', `“${t.title}” is done`)}>It's done</Btn>
          : work && ['accepted', 'ready', 'assigned', 'blocked', 'reopened'].includes(t.status) && ready ? (t.kind === 'milestone' ? <Btn go aria-busy={busy} onClick={() => to('completed', `“${t.title}” is done`)}>We're there</Btn> : t.people_yes < t.people_needed && manage ? <Btn go href={`/events/${id}/crew?job=${t.id}`}>Find people</Btn> : <Btn go aria-busy={busy} onClick={() => to('in_progress', `“${t.title}” has started`)}>{t.status === 'blocked' ? 'Unstuck, carry on' : 'Start it'}</Btn>)
          : manage && t.people_yes < t.people_needed && !DONE.includes(t.status) ? <Btn go href={`/events/${id}/crew?job=${t.id}`}>Find people</Btn> : null}</Acts>
      {manage && t.people_yes < t.people_needed && ready && t.status !== 'in_progress' && !DONE.includes(t.status) && t.people_yes > 0 && <TextBtn onClick={() => to('in_progress', `“${t.title}” has started`)}>Start with who's here</TextBtn>}
    </Panel>
  );
}

function NewTeam({ id }: { id: number }) {
  const [name, setName] = useState('');
  const { act, error, busy } = useAct();
  return <form onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/events/${id}/teams`, { name }), () => { setName(''); toast('Team added'); }); }}><Field label="Team name" value={name} set={setName} required maxLength={40} /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Add team</button></Acts></form>;
}
