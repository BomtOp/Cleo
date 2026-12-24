/**
 * Works out what the quad (the home screen) should show. No drawing here: both apps call this and
 * then draw the answer their own way, so they can't disagree about what's wrong.
 */
import type { Status } from './figures';
import type { Candidates, Crew, Incident, Overview, Plan, RunItem, Task } from './types';
import { first, minutes, plural, status, time, when } from './words';

export type Art = 'lights' | 'desk' | 'stage' | 'gate' | 'tent';
export type Post = { key: string; name: string; art: Art; status: Status; tip: string; people: { id: number; name: string }[] };
/** Something Cleo suggests: approve a recovery option, or ask a person directly. */
export type Choice = {
  key: string; title: string; person?: { id: number; name: string }; fit: 'yes' | 'maybe' | 'no'; why: [Status, string][]; hint: string;
  planId?: number; offer?: { taskId: number; userId: number };
};
export type Row = { key: string; at: string; title: string; who: string; status: Status; word: string; link?: string };
export type Quad = {
  mode: 'trouble' | 'waiting' | 'set'; headline: string; say: string; posts: Post[]; gap: number | null; choices: Choice[]; rows: Row[];
  incidentId?: number; task?: Task; asked?: { id: number; name: string };
};

/** What the drawing of the quad needs to know. */
export type QuadView = {
  state: 'load' | 'empty' | 'error' | 'trouble' | 'ask' | 'waiting' | 'set';
  posts: Post[]; gap: number | null; choices: Choice[]; picked: string | null; asked?: { id: number; name: string };
};

const DONE = ['completed', 'waived', 'cancelled'];
const SOON = 180; // minutes ahead that a missing person counts as trouble

export function artFor(team: string): Art {
  const t = team.toLowerCase();
  if (/light|media|photo|camera/.test(t)) return 'lights';
  if (/\bav\b|sound|audio|tech/.test(t)) return 'desk';
  if (/stage|show|programme|perform/.test(t)) return 'stage';
  if (/gate|registration|entry|security|welcome|door/.test(t)) return 'gate';
  return 'tent';
}

const teamOf = (t: Task) => t.team ?? 'Everyone';
const short = (t: Task) => t.people_needed - t.people_yes - t.people_asked;

/** Tasks that can't start until this one is done, nearest first. */
export function waitsOn(plan: Plan, id: number): number[] {
  const out: number[] = [];
  let edge = [id];
  while (edge.length) {
    edge = plan.links.filter((l) => l.kind === 'hard' && edge.includes(l.before) && !out.includes(l.after) && l.after !== id).map((l) => l.after);
    out.push(...edge.filter((x, i) => edge.indexOf(x) === i && !out.includes(x)));
  }
  return out;
}

/** The unstaffed task that matters most in the next few hours, if there is one. */
export function gapTask(plan: Plan, now: string): Task | undefined {
  return plan.tasks
    .filter((t) => !DONE.includes(t.status) && t.people_yes < t.people_needed && ['high', 'critical'].includes(t.criticality)
      && minutes(now, t.starts_at) < SOON && +new Date(t.ends_at) > +new Date(now))
    .sort((a, b) => short(b) - short(a) || +new Date(a.starts_at) - +new Date(b.starts_at))[0];
}

/** Ongoing problems come first, worst first. */
export function worstIncident(o: Overview): number | undefined {
  const rank = ['critical', 'high', 'medium', 'low'];
  return [...o.incidents].sort((a, b) => rank.indexOf(a.severity) - rank.indexOf(b.severity))[0]?.id;
}

export function quad(o: Overview, plan: Plan, crew: Crew, items: RunItem[], incident?: Incident | null, can?: Candidates | null): Quad {
  const now = o.now;
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  const open = plan.tasks.filter((t) => !DONE.includes(t.status));
  const missing = incident ? undefined : gapTask(plan, now);
  const origin = incident ? byId.get(incident.impacts[0]?.task_id ?? -1) : missing;
  const hit = new Set(incident ? incident.impacts.filter((i) => i.effect !== 'safe').map((i) => i.task_id) : origin ? [origin.id, ...waitsOn(plan, origin.id)] : []);
  const waiting = incident ? incident.status === 'recovering' : !!missing && short(missing) <= 0;

  // Four posts: something that works, then where it went wrong, then what waits on it.
  const names = [...new Set(open.map(teamOf))];
  const hitTeams = [...new Set([...hit].map((id) => byId.get(id)).filter((t): t is Task => !!t).map(teamOf))];
  const calm = names.filter((n) => !hitTeams.includes(n));
  const rest = plan.teams.map((t) => t.name).filter((n) => !names.includes(n));
  const order = (hitTeams.length ? [...calm.slice(0, 1), ...hitTeams, ...calm.slice(1), ...rest] : [...names, ...rest]).slice(0, 4);
  const posts = order.map((name): Post => {
    const mine = plan.tasks.filter((t) => teamOf(t) === name && t.status !== 'cancelled');
    const next = mine.find((t) => !DONE.includes(t.status) && t.kind === 'task');
    const people = crew.assignments.filter((a) => a.task_id === next?.id && ['active', 'accepted'].includes(a.status)).map((a) => ({ id: a.user_id, name: a.name }));
    const base = { key: name, name, art: artFor(name), people };
    if (origin && teamOf(origin) === name) {
      const people = waiting ? [] : base.people.filter(() => incident?.kind !== 'no_show' && !missing);
      return { ...base, people, status: waiting ? 'time' : 'bad', tip: incident ? incident.title : `“${origin.title}” needs ${plural(origin.people_needed - origin.people_yes, 'more person', 'more people')}.` };
    }
    const stuck = mine.find((t) => hit.has(t.id));
    if (stuck) return { ...base, status: 'time', tip: `“${stuck.title}” is waiting${origin ? ` for ${teamOf(origin)}` : ''}.` };
    if (!next) return { ...base, status: 'ok', tip: mine.length ? `${name} is finished.` : `${name} has no jobs yet.` };
    if (next.people_yes < next.people_needed)
      return { ...base, status: 'time', tip: `“${next.title}” still needs ${plural(next.people_needed - next.people_yes, 'person', 'people')} by ${time(next.starts_at)}.` };
    return { ...base, status: 'ok', tip: people.length ? `${first(people[0].name)} has “${next.title}”, ${time(next.starts_at)}.` : `“${next.title}” is on track.` };
  });
  const gap = origin ? order.indexOf(teamOf(origin)) : null;

  const choices: Choice[] = [];
  if (incident) {
    for (const p of incident.plans.filter((p) => p.status === 'awaiting_approval')) {
      choices.push({
        key: `p${p.id}`, title: p.title, planId: p.id, person: p.people.length === 1 ? p.people[0] : undefined, fit: choices.length ? 'maybe' : 'yes',
        why: [...p.reasons.map((r): [Status, string] => ['ok', r]), ...p.tradeoffs.map((r): [Status, string] => ['time', r])], hint: p.reasons[0] ?? '',
      });
    }
  } else if (origin && !waiting && can) {
    can.can.slice(0, 3).forEach((c, i) => choices.push({
      key: `u${c.user_id}`, title: `Ask ${c.name}`, person: { id: c.user_id, name: c.name }, fit: i ? 'maybe' : 'yes', hint: c.reasons[0] ?? '',
      why: c.reasons.map((r) => ['ok', r]), offer: { taskId: origin.id, userId: c.user_id },
    }));
  }
  if (origin && !waiting && can && choices.filter((c) => c.person).length > 0 && choices.filter((c) => c.person).length < 3) {
    const no = can.cannot[0];
    if (no) choices.push({ key: `n${no.user_id}`, title: '', person: { id: no.user_id, name: no.name }, fit: 'no', hint: no.reason, why: [['bad', no.reason]] });
  }

  const offered = missing && crew.assignments.find((a) => a.task_id === missing.id && a.status === 'offered');
  const asked = incident?.plans.find((p) => p.waiting)?.people[0] ?? (offered ? { id: offered.user_id, name: offered.name } : undefined);
  const team = origin ? teamOf(origin) : '';
  const waits = [...hit].filter((id) => id !== origin?.id).length;
  const heads: Record<string, string> = {
    no_show: `Nobody's on ${team}`, equipment_down: `${team || 'Something'} is down`, speaker_delay: 'The speaker is late', venue_closed: 'We need a new room',
    gate_overflow: 'The gate is packed', other: 'Something came up',
  };
  const resting: Record<string, [string, string]> = {
    draft: ["Let's get planning", "Add the jobs, find the people, then send it for approval."],
    proposed: ['Waiting for a yes', 'The plan is with the people who approve events. You can keep working on it.'],
    approved: ["Everyone's in place", 'Approved and ready. The next few hours have the people they need.'],
    live: ["Everyone's in place", 'Every important job in the next three hours has someone on it.'],
    wrap_up: ["That's a wrap", 'Finish the last jobs, then write down what you learned under After.'],
    closed: ['All done', 'Replay the night under After, or start the next one from its runbook.'],
    cancelled: ['Called off', 'Nothing left to do here.'],
  };
  let mode: Quad['mode'] = 'set';
  let [headline, say] = resting[o.event.status] ?? resting.live;
  // Early on, "everyone's in place" would be true only because nobody is needed yet.
  const unfilled = open.reduce((n, t) => n + Math.max(0, t.people_needed - t.people_yes), 0);
  if (['approved', 'live'].includes(o.event.status) && unfilled && !posts.some((p) => p.status === 'ok')) {
    const next = open.filter((t) => t.people_yes < t.people_needed).sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at))[0];
    [headline, say] = [`${plural(unfilled, 'spot')} to fill`, `Nothing is urgent yet. “${next.title}” comes first, ${when(next.starts_at)}.`];
  }
  if (origin || incident) {
    mode = waiting ? 'waiting' : 'trouble';
    headline = waiting ? (asked ? `Waiting for ${first(asked.name)}` : 'Fix under way') : incident ? heads[incident.kind] ?? heads.other : `${team} needs someone`;
    const held = waits ? ` ${plural(waits, 'more job waits', 'more jobs wait')} on it.` : '';
    const drag = choices.some((c) => c.person && c.fit !== 'no');
    say = waiting
      ? asked ? `${first(asked.name)} has been asked and hasn't answered yet. I'll bring the other options back if it's a no.` : 'The fix is approved. I\'ll close this once every step is finished.'
      : `${incident ? incident.title : `“${origin!.title}” starts at ${time(origin!.starts_at)} without enough people`}.${held}${drag ? ' Drag someone over, or take my first pick.' : ''}`;
  }

  const near = open.filter((t) => t.kind === 'task' && +new Date(t.ends_at) > +new Date(now)).map((t): Row & { rank: number } => {
    const people = crew.assignments.filter((a) => a.task_id === t.id && ['active', 'accepted'].includes(a.status)).map((a) => first(a.name));
    const need = t.people_needed - t.people_yes;
    const [s, w]: [Status, string] = t.id === origin?.id ? (waiting ? ['time', 'Asked'] : ['bad', 'Stuck']) : hit.has(t.id) ? ['time', 'Waiting']
      : need > 0 ? ['time', `Needs ${need}`] : status('task', t.status);
    return { key: `t${t.id}`, at: t.starts_at, title: t.title, who: people.join(' and ') || teamOf(t), status: s, word: w, rank: t.id === origin?.id ? 0 : hit.has(t.id) ? 1 : 2 };
  });
  const shows = items.filter((i) => ['scheduled', 'live'].includes(i.status)).map((i): Row & { rank: number } => ({
    key: `r${i.id}`, at: i.starts_at, title: i.title, who: [i.speaker, i.venue].filter(Boolean).join(', '), rank: 2,
    status: i.status === 'live' ? 'ok' : i.readiness && !i.readiness.ready ? 'time' : 'ok', word: i.status === 'live' ? 'On now' : i.readiness && !i.readiness.ready ? 'Not ready' : 'Ready',
  }));
  const rows = [...near, ...shows].sort((a, b) => a.rank - b.rank || +new Date(a.at) - +new Date(b.at)).slice(0, 5).sort((a, b) => +new Date(a.at) - +new Date(b.at));

  return { mode, headline, say, posts, gap: gap === -1 ? null : gap, choices, rows, incidentId: incident?.id, task: origin, asked: waiting ? asked : undefined };
}

/** Left to right by how many jobs come first; top to bottom by start time. */
export function layout(plan: Plan) {
  const tasks = plan.tasks.filter((t) => t.status !== 'cancelled');
  const depth = new Map<number, number>();
  const find = (id: number): number => {
    if (!depth.has(id)) {
      depth.set(id, 0); // the backend refuses loops; this keeps a bad answer from hanging the page
      depth.set(id, Math.max(0, ...plan.links.filter((l) => l.after === id).map((l) => find(l.before) + 1)));
    }
    return depth.get(id)!;
  };
  const rows: number[] = [];
  return tasks.map((t) => { const x = find(t.id); rows[x] = (rows[x] ?? -1) + 1; return { t, x: x * 240, y: rows[x] * 96 }; });
}
