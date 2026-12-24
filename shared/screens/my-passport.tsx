'use client';
import type { Passport as Record } from '@cleo/shared';
import { Passport } from '../parts/passport';
import { Screen } from '@/components/screen';
import { Acts, Btn, None, Oops, P, Panel, Row, Rows, TextBtn } from '@/components/ui';
import { download, share, useAct, useApi } from '@/lib/data';

export default function MyPassport() {
  const read = useApi<Record>('/me/passport');
  const mine = useApi<{ id: number; event: string; kind: string; cancelled_why: string | null }[]>('/me/certificates');
  const { act, error, busy } = useAct();
  const copy = () => share(`/passport/${read.data!.user_id}/${read.data!.code}`, 'Link copied');
  return <Screen title="What you've done" needs={[read]}>{read.data && <><Passport p={read.data} /><Panel title="Save your certificates">{mine.data?.length ? <Rows>{mine.data.map((c) => <Row key={c.id} later={!!c.cancelled_why} title={c.event} detail={c.cancelled_why ? `Cancelled: ${c.cancelled_why}` : c.kind} end={c.cancelled_why ? null : <TextBtn onClick={() => act(() => download('certificate', c.id))}>Save</TextBtn>} />)}</Rows> : <None>You get one after an event you helped at or went to.</None>}<Oops>{error}</Oops></Panel><Panel><P>Anyone with the link sees this page and nothing else about you. Changing your password makes the old link stop working.</P><Acts><Btn busy={busy} onClick={() => act(() => download('record', 0))}>Save as PDF</Btn><Btn go onClick={copy}>Copy my link</Btn></Acts></Panel></>}</Screen>;
}
