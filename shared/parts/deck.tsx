import { type EventOut, plural, rupees, type Ticket } from '@cleo/shared';
import { Poster } from '@/components/fun';
import { Swipe } from '@/components/swipe';
import { Acts, Big, Btn, Oops, Panel, Small } from '@/components/ui';
import { api, toast, useAct, useKept } from '@/lib/data';
import { useGo } from '@/lib/route';

/** Flick through what's coming: right to get a seat, left to pass. */
export function Deck({ events }: { events: EventOut[] }) {
  const [passed, setPassed] = useKept<number[]>('cleo.passed', []);
  const { act, error, busy } = useAct();
  const go = useGo();
  const open = events.filter((e) => e.my_role === 'guest' && !e.my_registration && ['approved', 'live'].includes(e.status) && e.registration_open);
  const left = open.filter((e) => !passed.includes(e.id));
  const e = left[0];
  if (!open.length) return null;
  if (!e) return <Panel title="That's all of them"><Big>You've been through everything that's coming up.</Big><Acts><Btn onClick={() => setPassed([])}>Look again</Btn></Acts></Panel>;
  const seats = e.seats_left;
  const answer = async (yes: boolean) => {
    if (yes) return act(() => api.post<Ticket>(`/events/${e.id}/register`), (t) => { if (t.status === 'held' && t.payment) go.push(`/me/payments/${t.payment.id}`); else toast(t.status === 'waitlisted' ? "You're on the waitlist" : "You're in! Your ticket is ready"); });
    setPassed([...passed, e.id]);
    return true;
  };
  return <Panel title="Fancy this one?">
    <Swipe key={e.id} answer={answer} yes="I'm in!" no="Pass"><Poster e={{ ...e, colour: e.club.colour }} href={`/events/${e.id}`} big /></Swipe>
    <Small>{`${e.club.name}. ${e.price ? rupees(e.price) : 'Free'}. ${seats > 0 ? `${plural(seats, 'seat')} left.` : 'Full, but you can join the waitlist.'} Swipe right if you're in, left to pass.`}</Small>
    <Oops>{error}</Oops>
    <Acts><Btn small disabled={busy} onClick={() => answer(false)}>Pass</Btn><Btn go busy={busy} onClick={() => answer(true)}>I'm in</Btn></Acts>
    {left.length > 1 && <Small>{`${left.length - 1} more after this.`}</Small>}
  </Panel>;
}
