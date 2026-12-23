'use client';
import {  } from '@/components/ui';
import type { Passport as Record } from '@cleo/shared';
import { Passport } from '../parts/passport';
import { Screen } from '@/components/screen';
import { useParam } from '@/lib/route';
import { useApi } from '@/lib/data';

/** Public proof of volunteering. The code in the link is what makes it readable. */
export default function PublicPassport() {
  const [user, code] = [useParam('user'), useParam('code')];
  const read = useApi<Record>(`/passport/${user}/${encodeURIComponent(code)}`);
  return <Screen bare title={read.data ? `What ${read.data.name} has done` : ''} needs={[read]}>{read.data && <Passport p={read.data} />}</Screen>;
}
