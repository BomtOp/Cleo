import { cap, type ClubRow, date, plural } from '@cleo/shared';
import { Fragment, useState } from 'react';
import { B, Br, Chips, Face, Field, NameLink, None, Row, Rows, Word } from '@/components/ui';

const FILTERS: Record<string, (c: ClubRow) => unknown> = {
  Mine: (c) => c.my_role, 'Taking people': (c) => c.recruiting, 'Something coming up': (c) => c.next_event,
};
const next = (c: ClubRow) => (!c.next_event ? c.events_run ? `${plural(c.events_run, 'event')} so far` : '' : c.next_event.status === 'live' ? `On now: ${c.next_event.name}` : `Next: ${c.next_event.name}, ${date(c.next_event.starts_at)}`);
const about = (c: ClubRow) => <>{[
  c.tagline, c.meets && `Meets ${c.meets}`, `${plural(c.members, 'member')}${c.president ? `, run by ${c.president.name}` : ''}`, next(c), c.recruiting && !c.my_role && <B>Taking new people</B>,
].filter(Boolean).map((line, i) => <Fragment key={i}>{i > 0 && <Br />}{line}</Fragment>)}</>;

/** Every club the same way: what it is, when it meets, who runs it and what's next. Your own come first. */
export function ClubList({ clubs }: { clubs: ClubRow[] }) {
  const [on, setOn] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const list = clubs.filter((c) => on.every((f) => FILTERS[f](c)) && `${c.name} ${c.tagline} ${c.president?.name ?? ''}`.toLowerCase().includes(words))
    .sort((a, b) => Number(!!b.my_role) - Number(!!a.my_role));
  return <>
    <Chips list={Object.keys(FILTERS)} on={on} flip={(f) => setOn(on.includes(f) ? on.filter((x) => x !== f) : [...on, f])} />
    {clubs.length > 6 && <Field label="Find a club" value={find} set={setFind} placeholder="Music, robots, a name" />}
    {list.length ? <Rows>{list.map((c) => <Row key={c.id} lead={c.president ? <Face id={c.president.id} /> : undefined} title={<NameLink href={`/clubs/${c.id}`}>{c.name}</NameLink>} detail={about(c)} end={c.my_role ? <Word>{cap(c.my_role)}</Word> : null} />)}</Rows> : <None>No club fits that.</None>}
  </>;
}
