'use client';
import type { Passport as P } from '@cleo/shared';
import { Passport } from '@/components/passport';
import { Screen } from '@/components/screen';
import { Acts, Btn, Panel } from '@/components/ui';
import { toast, useApi } from '@/lib/data';

export default function MyPassport() {
  const read = useApi<P>('/me/passport');
  const copy = async () => { const url = `${location.origin}/passport/${read.data!.user_id}/${read.data!.code}`; try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link', url); } };
  return <Screen title="What you've done" needs={[read]}>{read.data && <><Passport p={read.data} /><Panel><p>Anyone with the link sees this page and nothing else about you. Changing your password makes the old link stop working.</p><Acts><Btn onClick={() => print()}>Print it</Btn><Btn go onClick={copy}>Copy my link</Btn></Acts></Panel></>}</Screen>;
}
