import { plural, time } from '@cleo/shared';
import { type ReactNode } from 'react';
import { Tick } from '@/components/fun';
import { Meter, Row, Rows, Small, Tag, Time } from '@/components/ui';

type Item = { id: number; title: string; speaker: string; starts_at: string; status: string; venue: string | null };
/** The running order with a tick for every part that's done. Organisers tick; everyone else watches the ticks land. */
export function Timetable<T extends Item>({ list, flip, name, detail, end }: { list: T[]; flip?: (i: T) => void; name?: (i: T) => ReactNode; detail?: (i: T) => string; end?: (i: T) => ReactNode }) {
  const done = list.filter((i) => i.status === 'done').length;
  return <>
    <Meter part={done} of={list.length} label={`${done} of ${plural(list.length, 'part')} done`} />
    <Small>{done === list.length ? 'All done. What a day.' : `${done} of ${plural(list.length, 'part')} done`}{flip && done < list.length && '. Tick each one as it ends.'}</Small>
    <Rows>{list.map((i) => <Row key={i.id} lead={<Tick on={i.status === 'done'} label={`${i.title} is done`} flip={flip && (() => flip(i))} />}
      title={name ? name(i) : i.title} detail={(detail ? [time(i.starts_at), detail(i)] : [i.speaker, i.venue]).filter(Boolean).join(', ')}
      end={end ? end(i) : i.status === 'live' ? <Tag is="ok">On now</Tag> : i.status === 'done' ? null : <Time>{time(i.starts_at)}</Time>} />)}</Rows>
  </>;
}
