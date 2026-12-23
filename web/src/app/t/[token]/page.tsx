'use client';
import { lookFor, type Shift, timeFull, when } from '@cleo/shared';
import { useParams } from 'next/navigation';
import { Screen, Stander } from '@/components/screen';
import { Acts, Btn, Good, Oops, Panel } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';

/** One shift, for someone who hasn't signed in. The link itself is the permission. */
export default function ShiftLink() {
  const { token } = useParams<{ token: string }>();
  const read = useApi<Shift & { name: string }>(`/t/${encodeURIComponent(token)}`);
  const { act, error, busy } = useAct();
  const s = read.data;
  const answer = (accept: boolean) => act(() => api.post(`/t/${token}/answer`, { accept }));
  const title = !s ? '' : s.status === 'offered' ? `Can you do this, ${s.name}?` : s.status === 'accepted' ? "You're on it" : s.status === 'active' ? "You're checked in" : s.status === 'declined' ? 'No problem' : 'This one has moved on';
  return (
    <Screen bare title={title} needs={[read]} scene={<div className="set"><Stander look={lookFor(s?.id ?? 3)} x={18} wave={s?.status === 'offered'} /></div>}>
      {s && <Panel title={s.task.title}><p className="big">{when(s.starts_at)} to {timeFull(s.ends_at)}.</p><p>{s.event.name}{s.task.team && `, ${s.task.team} team`}. {s.task.description}</p><Oops>{error}</Oops>
        {s.status === 'offered' && <>{s.offer_expires_at && <small>Answer by {timeFull(s.offer_expires_at)}, then they ask someone else.</small>}<Acts><Btn small aria-busy={busy} onClick={() => answer(false)}>Can't do it</Btn><Btn go aria-busy={busy} onClick={() => answer(true)}>I'll do it</Btn></Acts></>}
        {s.status === 'accepted' && <><small>Keep this link. Tap the button when you get there.</small><Acts><Btn go aria-busy={busy} onClick={() => act(() => api.post(`/t/${token}/check-in`))}>I'm here</Btn></Acts></>}
        {s.status === 'active' && <Good>The organisers can see you've arrived.</Good>}
        {s.status === 'declined' && <p>They'll ask someone else.</p>}
        {!['offered', 'accepted', 'active', 'declined'].includes(s.status) && <p>There's nothing more for you to do here.</p>}
      </Panel>}
    </Screen>
  );
}
