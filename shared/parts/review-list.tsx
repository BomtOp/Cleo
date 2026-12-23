import { away, type Rating, type Review } from '@cleo/shared';
import { type ReactNode } from 'react';
import { Stars } from '@/components/fun';
import { P, Row, Rows, Small } from '@/components/ui';

export const howMany = (r: Rating) => `${r.average} from ${r.count} ${r.count === 1 ? 'review' : 'reviews'}`;
/** What people said, newest first. `tools` adds buttons under each one. */
export const ReviewList = ({ list, club, tools }: { list: Review[]; club: string; tools?: (r: Review) => ReactNode }) => <Rows>{list.map((r) => <Row key={r.id} title={r.mine ? 'You' : r.by} detail={away(r.created_at)} end={<Stars n={r.stars} />} later={r.hidden}>
  {!!r.text && <P>{r.text}</P>}{!!r.reply && <Small>{`${club} replied: ${r.reply}`}</Small>}{tools?.(r)}</Row>)}</Rows>;
