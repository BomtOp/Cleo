'use client';
import type { Passport as Record } from '@cleo/shared';
import { Passport } from '../parts/passport';
import { Screen } from '@/components/screen';
import { Acts, Btn, P, Panel } from '@/components/ui';
import { printPage, share, useApi } from '@/lib/data';

export default function MyPassport() {
  const read = useApi<Record>('/me/passport');
  const copy = () => share(`/passport/${read.data!.user_id}/${read.data!.code}`, 'Link copied');
  return <Screen title="What you've done" needs={[read]}>{read.data && <><Passport p={read.data} /><Panel><P>Anyone with the link sees this page and nothing else about you. Changing your password makes the old link stop working.</P><Acts><Btn onClick={printPage}>Print it</Btn><Btn go onClick={copy}>Copy my link</Btn></Acts></Panel></>}</Screen>;
}
