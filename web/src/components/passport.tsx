import { date, minutes, type Passport as P, plural } from '@cleo/shared';
import { None, Panel, Row, Rows, Tag, Why } from './ui';

export const Passport = ({ p }: { p: P }) => <>
  <Panel title={p.name}><div className="nums"><div><b>{p.events}</b>{p.events === 1 ? 'event' : 'events'}</div><div><b>{p.hours}</b>hours</div><div><b>{p.work.length}</b>{p.work.length === 1 ? 'shift' : 'shifts'}</div></div>
    {p.verified_skills.length ? <Why items={p.verified_skills.map((s) => ['ok', `${s}, checked by a club lead`])} /> : <p>No skills checked by a club lead yet.</p>}</Panel>
  <Panel title={plural(p.work.length, 'finished shift')}>{p.work.length ? <Rows>{p.work.map((w, i) => <Row key={i} title={w.title} detail={`${w.event}, ${date(w.starts_at)}. ${minutes(w.starts_at, w.ends_at)} min${w.team ? `, ${w.team}` : ''}`} end={w.checked_in ? <Tag is="ok">Checked in</Tag> : null} />)}</Rows> : <None>Finished shifts show up here on their own.</None>}</Panel>
</>;
