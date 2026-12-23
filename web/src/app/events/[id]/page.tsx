'use client';
import { useId } from '@/lib/route';
import { QuadHome } from '@/components/quad-home';
import { Screen } from '@/components/screen';
import { GuestEvent } from '@/components/guest-event';
import { useEvent } from '@/lib/data';

/** The same address shows the quad to people working on the event, and the poster to everyone else. */
export default function Page() {
  const id = useId();
  const event = useEvent(id);
  if (!event.data) return <Screen title="" needs={[event]}>{null}</Screen>;
  return event.data.my_role === 'guest' ? <GuestEvent slug={event.data.slug} id={id} mine={event.data.my_registration} /> : <QuadHome key={id} id={id} />;
}
