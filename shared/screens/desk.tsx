'use client';
import { plural, rupees, when } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Btn, Good, Meter, None, Nums, Panel, Row, Rows, Small, Stack, Tag, TextLink } from '@/components/ui';
import { useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';
import type { Team } from './committee';

type Desk = { readiness: number; teams: Team[]; tasks: { all: number; done: number; pending: number; overdue: { id: number; title: string; team: string | null; ends_at: string }[] }; papers: { approved: number; waiting: number; trouble: number };
  money: { planned: number; spent: number }; bookings: Record<string, number>; needs: { id: number; name: string }[]; coming: { title: string; at: string; kind: string }[]; risks: { id: number; title: string; score: number; fallback: string }[]; problems: number; steps: { name: string; state: 'ok' | 'time' | 'todo'; note: string; page: string; club?: number }[] };

/** The event head's view: every department, and whatever is off track, on one page. */
export default function DeskPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Desk>(`/events/${id}/desk`, 15000);
  useLive(id);
  const d = read.data;
  const to = (p: string) => `/events/${id}/${p}`;
  // The first thing that's wrong gets the orange button.
  const next: [string, string] | null = !d ? null : d.problems ? [`Sort ${plural(d.problems, 'open problem')}`, to('incidents')] : d.tasks.overdue.length ? [`See ${plural(d.tasks.overdue.length, 'late job')}`, to('plan')] : d.papers.trouble ? ['Fix a permission', to('permissions')] : d.money.spent > d.money.planned ? ['Look at the budget', to('money')] : null;
  const wrong = !d ? 0 : d.problems + d.tasks.overdue.length + d.papers.trouble + d.needs.length;
  return <Screen title={wrong ? `${plural(wrong, 'thing')} need${wrong === 1 ? 's' : ''} you` : 'On track'} event={event.data} needs={[event, read]} wide>{d && <>
    <Stack>
      <Panel title={`${d.readiness}% ready`}><Meter part={d.readiness} of={100} label={`${d.readiness} percent ready`} /><Nums items={[[d.tasks.done, 'jobs done'], [d.tasks.pending, 'to do'], [d.tasks.overdue.length, 'late']]} />{next ? <Acts><Btn go href={next[1]}>{next[0]}</Btn></Acts> : <Good>Nothing is off track right now.</Good>}</Panel>
      <Panel title="Departments">{d.teams.length ? <Rows>{d.teams.map((t) => <Row key={t.id} title={<TextLink href={to(`committee/${t.id}`)}>{t.name}</TextLink>} detail={`${plural(t.crew, 'person', 'people')}, ${t.done} of ${plural(t.jobs, 'job')} done`} end={<Tag is={t.jobs && t.done === t.jobs ? 'ok' : 'time'}>{t.jobs ? `${Math.round((t.done / t.jobs) * 100)}%` : 'No jobs'}</Tag>}><Meter part={t.done} of={t.jobs} label={`${t.name}: ${t.done} of ${t.jobs} jobs done`} /></Row>)}</Rows> : <None>No departments yet. Add them under Crew, Committee.</None>}</Panel>
      {!!d.tasks.overdue.length && <Panel title="Late jobs"><Rows>{d.tasks.overdue.slice(0, 6).map((t) => <Row key={t.id} title={t.title} detail={`${t.team ?? 'No department'}, was due ${when(t.ends_at)}`} end={<Tag is="bad">Late</Tag>} />)}</Rows>{d.tasks.overdue.length > 6 && <Small>{`And ${d.tasks.overdue.length - 6} more in Tasks.`}</Small>}</Panel>}
      <Panel title="From idea to handover"><Rows>{d.steps.map((s) => <Row key={s.name} title={<TextLink href={s.club ? `/clubs/${s.club}/handover` : to(s.page).replace(/\/$/, '')}>{s.name}</TextLink>} detail={s.note} end={<Tag is={s.state === 'ok' ? 'ok' : 'time'}>{s.state === 'ok' ? 'Done' : s.state === 'time' ? 'Under way' : 'Not yet'}</Tag>} />)}</Rows></Panel>
    </Stack>
    <Stack>
      <Panel title="Permissions"><Nums items={[[d.papers.approved, 'approved'], [d.papers.waiting, 'waiting'], [d.papers.trouble, 'need work']]} /><TextLink href={to('permissions')}>Open permissions</TextLink></Panel>
      <Panel title="Budget"><Meter part={d.money.spent} of={d.money.planned} label={`${rupees(d.money.spent)} of ${rupees(d.money.planned)} spent`} /><Small>{`${rupees(d.money.spent)} spent of ${rupees(d.money.planned)} planned`}</Small><TextLink href={to('money')}>Open the budget</TextLink></Panel>
      <Panel title="Rooms and kit"><Nums items={[[d.bookings.confirmed ?? 0, 'booked'], [d.bookings.requested ?? 0, 'asked for'], [d.needs.length, 'broken']]} />{!!d.needs.length && <Rows>{d.needs.map((n) => <Row key={n.id} title={n.name} end={<Tag is="bad">Not working</Tag>} />)}</Rows>}<TextLink href={to('resources')}>Open rooms and kit</TextLink></Panel>
      <Panel title="Coming up">{d.coming.length ? <Rows>{d.coming.map((x, i) => <Row key={i} title={x.title} detail={when(x.at)} />)}</Rows> : <None>Nothing left on the calendar.</None>}</Panel>
      <Panel title="Biggest risks">{d.risks.length ? <Rows>{d.risks.map((r) => <Row key={r.id} title={r.title} detail={r.fallback ? `Plan B: ${r.fallback}` : 'No plan B yet'} end={<Tag is={r.score >= 12 && !r.fallback ? 'bad' : 'time'}>{r.score >= 12 ? 'High' : r.score >= 6 ? 'Medium' : 'Low'}</Tag>} />)}</Rows> : <None>None written down.</None>}<TextLink href={to('risks')}>Open risks</TextLink></Panel>
    </Stack></>}</Screen>;
}
