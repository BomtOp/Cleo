'use client';
import type { Passport as P } from '@cleo/shared';
import { useParams } from 'next/navigation';
import { Passport } from '@/components/passport';
import { Screen } from '@/components/screen';
import { useApi } from '@/lib/data';

/** Public proof of volunteering. The code in the link is what makes it readable. */
export default function PublicPassport() {
  const { user, code } = useParams<{ user: string; code: string }>();
  const read = useApi<P>(`/passport/${user}/${encodeURIComponent(code)}`);
  return <Screen bare title={read.data ? `What ${read.data.name} has done` : ''} needs={[read]}>{read.data && <Passport p={read.data} />}</Screen>;
}
