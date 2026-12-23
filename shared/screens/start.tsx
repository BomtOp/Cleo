'use client';
import { useEffect } from 'react';
import { Screen } from '@/components/screen';
import { useApi, useLiveEvent, useMe } from '@/lib/data';
import { useGo } from '@/lib/route';

/** Sends people to where they're needed: into an event while it's running, and to the campus home the rest of the time. */
export default function Start() {
  const me = useMe();
  const events = useApi<unknown[]>('/events');
  const live = useLiveEvent();
  const go = useGo();
  useEffect(() => {
    if (me.error?.status === 401) go.replace('/signin');
    else if (me.data && events.data) go.replace(!live ? '/campus' : live.my_role === 'crew' ? '/me' : `/events/${live.id}`);
  }, [me.data, me.error, events.data, live, go]);
  return <Screen bare title="One moment" needs={[{ ...me, data: undefined, error: me.error?.status === 401 ? undefined : me.error }]}>{null}</Screen>;
}
