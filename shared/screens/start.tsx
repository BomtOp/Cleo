'use client';
import { useEffect } from 'react';
import { Screen } from '@/components/screen';
import { useMe } from '@/lib/data';
import { useGo } from '@/lib/route';

/** Everyone starts at the same home. Anything waiting for them, and an event they're working on, is at the top of it. */
export default function Start() {
  const me = useMe();
  const go = useGo();
  useEffect(() => {
    if (me.error?.status === 401) go.replace('/signin');
    else if (me.data) go.replace('/campus');
  }, [me.data, me.error, go]);
  return <Screen bare title="One moment" needs={[{ ...me, data: undefined, error: me.error?.status === 401 ? undefined : me.error }]}>{null}</Screen>;
}
