'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Screen } from '@/components/screen';
import { useApi, useCurrentEvent, useMe } from '@/lib/data';

/** Sends people to where they're needed: organisers to their event, volunteers to their shifts, everyone else to what's on. */
export default function Start() {
  const me = useMe();
  const events = useApi<unknown[]>('/events');
  const current = useCurrentEvent();
  const router = useRouter();
  useEffect(() => {
    if (me.error?.status === 401) router.replace('/signin');
    else if (me.data && events.data) router.replace(current?.my_role === 'crew' ? '/me' : current ? `/events/${current.id}` : me.data.campus_role === 'student' ? '/events' : '/approvals');
  }, [me.data, me.error, events.data, current, router]);
  return <Screen bare title="One moment" needs={[{ ...me, data: undefined, error: me.error?.status === 401 ? undefined : me.error }]}>{null}</Screen>;
}
