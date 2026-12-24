import { type EventOut } from '@cleo/shared';
import { Acts, Btn, Panel, Row, Rows, Small, TextBtn, TextLink } from '@/components/ui';
import { useKept } from '@/lib/data';

/** A short way round for the judges. It only lists pages this person can open, so nobody lands on "Not yours to open". */
export function JudgeTour({ event }: { event?: EventOut }) {
  const [hidden, setHidden] = useKept('cleo.judge_tour_hidden', '');
  if (hidden === '1' || !event) return null;
  const role = event.my_role ?? 'guest';
  const lead = ['lead', 'organiser'].includes(role);
  const stops: [string, string, string][] = [
    ...(lead ? [['Mission control', 'The door, tasks, problems and radio on one page', 'mission'] as [string, string, string]] : []),
    ...(role !== 'guest' ? [['Radio', 'Voice clips, quick codes and live calls for the crew', 'radio'] as [string, string, string]] : []),
    ...(lead ? [['Announcements', 'Tell one group, and see who has read it', 'alerts'] as [string, string, string]] : []),
    ['Live Q&A', 'Questions people vote up, and polls', 'qa'],
    ...(lead ? [] : [['Recap', 'Your event in numbers', 'recap'] as [string, string, string]]),
  ];
  return (
    <Panel title="Judge tour">
      <Small>{`${event.name} is on now. Start with these.`}</Small>
      <Rows>{stops.map(([title, detail, page]) => <Row key={page} title={title} detail={detail} end={<TextLink href={`/events/${event.id}/${page}`}>Open</TextLink>} />)}</Rows>
      <Acts><TextBtn onClick={() => setHidden('1')}>Hide this</TextBtn><Btn small href="/search">Search</Btn></Acts>
    </Panel>
  );
}
