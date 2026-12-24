import { CERTS, date, minutes, type Passport as Record, plural } from '@cleo/shared';
import { Meter, None, Nums, P, Panel, Row, Rows, Small, Tag, TextLink, Why } from '@/components/ui';

export const Passport = ({ p }: { p: Record }) => <>
  <Panel title={p.name}><Nums items={[[p.events, p.events === 1 ? 'event' : 'events'], [p.hours, 'hours'], [p.work.length, p.work.length === 1 ? 'shift' : 'shifts'], [p.certificates.length, p.certificates.length === 1 ? 'certificate' : 'certificates']]} />
    {!!p.attendance?.all && <><Meter part={p.attendance.came} of={p.attendance.all} label={`Turned up to ${p.attendance.came} of ${plural(p.attendance.all, 'shift')}`} /><Small>{`Turned up to ${p.attendance.came} of ${plural(p.attendance.all, 'shift')}. Only you see this.`}</Small></>}
    {p.verified_skills.length ? <Why items={p.verified_skills.map((s) => ['ok', `${s}, checked by a club lead`])} /> : <P>No skills checked by a club lead yet.</P>}</Panel>
  {!!p.certificates.length && <Panel title="Certificates"><Rows>{p.certificates.map((c) => <Row key={c.code} title={c.event} detail={[CERTS[c.kind], c.detail, !!c.hours && plural(c.hours, 'hour'), date(c.issued_at)].filter(Boolean).join(', ')} end={<TextLink href={`/verify/${c.code}`}>Check it</TextLink>} />)}</Rows></Panel>}
  {!!p.posts.length && <Panel title="Posts held"><Rows>{p.posts.map((x, i) => <Row key={i} title={x.title} detail={`${x.event}, ${date(x.starts_at)}${x.responsibilities ? `. ${x.responsibilities}` : ''}`} />)}</Rows></Panel>}
  <Panel title={plural(p.work.length, 'finished shift')}>{p.work.length ? <Rows>{p.work.map((w, i) => <Row key={i} title={w.title} detail={`${w.event}, ${date(w.starts_at)}. ${minutes(w.starts_at, w.ends_at)} min${w.team ? `, ${w.team}` : ''}`} end={w.checked_in ? <Tag is="ok">Checked in</Tag> : null} />)}</Rows> : <None>Finished shifts show up here on their own.</None>}</Panel>
</>;
