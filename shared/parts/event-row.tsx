import { date, type EventOut, plural, status, timeFull } from '@cleo/shared';
import { NameLink, Row, Tag, Word } from '@/components/ui';

/** One event in a list. People working on it see how far along it is; everyone else sees whether they can come. */
export function EventRow({ e }: { e: EventOut }) {
  const [mark, word] = status('event', e.status);
  const left = e.capacity - e.going;
  const open = ['approved', 'live'].includes(e.status) && e.registration_open;
  const end = e.my_registration === 'held' ? <Tag is="time">Pay to keep it</Tag> : e.my_registration === 'confirmed' ? <Tag is="ok">You're going</Tag> : e.my_registration === 'waitlisted' ? <Tag is="time">On the waitlist</Tag>
    : e.my_role !== 'guest' || e.status === 'live' ? <Tag is={mark}>{word}</Tag> : open ? <Word>{left > 0 ? `${plural(left, 'place')} left` : 'Full'}</Word> : null;
  return <Row title={<NameLink href={`/events/${e.id}`}>{e.name}</NameLink>} end={end}
    detail={`${date(e.starts_at)}, ${timeFull(e.starts_at)}. ${e.club.name}${open ? ', open to everyone' : ''}${e.going ? `. ${plural(e.going, 'person', 'people')} ${e.status === 'closed' ? 'went' : 'going'}` : ''}`} />;
}
