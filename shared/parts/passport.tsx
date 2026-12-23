import { date, minutes, type Passport as Record, plural } from '@cleo/shared';
import { None, Nums, P, Panel, Row, Rows, Tag, Why } from '@/components/ui';

export const Passport = ({ p }: { p: Record }) => <>
  <Panel title={p.name}><Nums items={[[p.events, p.events === 1 ? 'event' : 'events'], [p.hours, 'hours'], [p.work.length, p.work.length === 1 ? 'shift' : 'shifts']]} />
    {p.verified_skills.length ? <Why items={p.verified_skills.map((s) => ['ok', `${s}, checked by a club lead`])} /> : <P>No skills checked by a club lead yet.</P>}</Panel>
  <Panel title={plural(p.work.length, 'finished shift')}>{p.work.length ? <Rows>{p.work.map((w, i) => <Row key={i} title={w.title} detail={`${w.event}, ${date(w.starts_at)}. ${minutes(w.starts_at, w.ends_at)} min${w.team ? `, ${w.team}` : ''}`} end={w.checked_in ? <Tag is="ok">Checked in</Tag> : null} />)}</Rows> : <None>Finished shifts show up here on their own.</None>}</Panel>
</>;
