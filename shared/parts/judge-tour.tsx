'use client';
import { Acts, Btn, Panel, Row, Rows, Small, TextBtn } from '@/components/ui';
import { useKept } from '@/lib/data';

/** Compact 90-second Guided Judge Tour for Dev Duel evaluators. */
export function JudgeTour({ liveEventId }: { liveEventId?: number }) {
  const [hidden, setHidden] = useKept('cleo.judge_tour_hidden', '');
  if (hidden === '1' || !liveEventId) return null;

  return (
    <Panel title="90-Second Judge Tour">
      <Small>Evaluating Cleo? Try these 4 signature workflows in order:</Small>
      <Rows>
        <Row title="1. Live Ops Mission Control" detail="Door check-in velocity, tent health, open incidents, and radio calls" end={<Btn small go href={`/events/${liveEventId}/mission`}>Open</Btn>} />
        <Row title="2. Team Radio & Voice Calls" detail="Crew walkie-talkie push-to-talk, quick codes, and WebRTC calls" end={<Btn small href={`/events/${liveEventId}/radio`}>Open</Btn>} />
        <Row title="3. Targeted Broadcasts & Receipts" detail="Audience-sliced alerts with Got it counts and 1-tap re-ping" end={<Btn small href={`/events/${liveEventId}/alerts`}>Open</Btn>} />
        <Row title="4. Live Speaker Q&A & Polls" detail="Upvoted audience questions, live polls, and speaker profiles" end={<Btn small href={`/events/${liveEventId}/qa`}>Open</Btn>} />
      </Rows>
      <Acts><Btn small href="/search">Quick Jump (⌘K)</Btn><Btn small href={`/events/${liveEventId}/recap`}>Event Recap</Btn><TextBtn onClick={() => setHidden('1')}>Hide tour</TextBtn></Acts>
    </Panel>
  );
}
