'use client';
import { lookFor, type Shift, timeFull, when } from '@cleo/shared';
import { Screen, Stander, Set } from '@/components/screen';
import { Acts, Big, Btn, Good, Oops, P, Panel, Small } from '@/components/ui';
import { useParam } from '@/lib/route';
import { api, useAct, useApi } from '@/lib/data';

/** One shift, for someone who hasn't signed in. The link itself is the permission. */
export default function ShiftLink() {
  const token = useParam('token');
  const read = useApi<Shift & { name: string }>(`/t/${encodeURIComponent(token)}`);
  const { act, error, busy } = useAct();
  const s = read.data;
  const answer = (accept: boolean) => act(() => api.post(`/t/${token}/answer`, { accept }));
  const title = !s ? '' : s.status === 'offered' ? `Can you do this, ${s.name}?` : s.status === 'accepted' ? "You're on it" : s.status === 'active' ? "You're checked in" : s.status === 'declined' ? 'No problem' : 'This one has moved on';
  return (
    <Screen bare title={title} needs={[read]} scene={<Set><Stander look={lookFor(s?.id ?? 3)} x={18} wave={s?.status === 'offered'} /></Set>}>
      {s && <Panel title={s.task.title}><Big>{when(s.starts_at)} to {timeFull(s.ends_at)}.</Big><P>{s.event.name}{s.task.team && `, ${s.task.team} team`}. {s.task.description}</P><Oops>{error}</Oops>
        {s.status === 'offered' && <>{s.offer_expires_at && <Small>Answer by {timeFull(s.offer_expires_at)}, then they ask someone else.</Small>}<Acts><Btn small busy={busy} onClick={() => answer(false)}>Can't do it</Btn><Btn go busy={busy} onClick={() => answer(true)}>I'll do it</Btn></Acts></>}
        {s.status === 'accepted' && <><Small>Keep this link. Tap the button when you get there.</Small><Acts><Btn go busy={busy} onClick={() => act(() => api.post(`/t/${token}/check-in`))}>I'm here</Btn></Acts></>}
        {s.status === 'active' && <Good>The organisers can see you've arrived.</Good>}
        {s.status === 'declined' && <P>They'll ask someone else.</P>}
        {!['offered', 'accepted', 'active', 'declined'].includes(s.status) && <P>There's nothing more for you to do here.</P>}
      </Panel>}
    </Screen>
  );
}
