'use client';
import { date, plural, time, timeFull, away } from '@cleo/shared';
import { api, useAct, useApi } from '@/lib/data';
import { Screen } from '@/components/screen';
import { Acts, B, Big, Br, Btn, Good, None, Oops, P, Panel, Row, Rows, Small, Tag, TextBtn, TextLink, Time } from '@/components/ui';
import type { TaskOpen } from '@cleo/shared';

type Poster = { id: number; name: string; summary: string; status: string; starts_at: string; ends_at: string; club: string; seats_left: number; registration_open: boolean;
  schedule: { title: string; speaker: string; starts_at: string; status: string; venue: string | null }[] };

/** What a poster would say, plus a seat. `mine` is undefined when nobody is signed in. */
export function GuestEvent({ slug, id, mine }: { slug: string; id?: number; mine?: string | null }) {
  const e = useApi<Poster>(`/public/events/${slug}`);
  const jobs = useApi<TaskOpen[]>(id ? `/events/${id}/open-jobs` : null);
  const { act, error, busy } = useAct();
  const p = e.data;
  const on = mine && mine !== 'cancelled';
  return (
    <Screen title={p?.name ?? ''} needs={[e]} bare={!id} event={id && p ? { id, name: p.name, my_role: 'guest' } : undefined}>
      {p && <>
        <Panel>
          <Big>{p.summary}</Big>
          <P><B>{date(p.starts_at)}, {time(p.starts_at)} to {timeFull(p.ends_at)}</B><Br />By {p.club}. {p.status === 'live' ? 'On now.' : p.status === 'closed' ? 'This one is over.' : `Starts ${away(p.starts_at)}.`}</P>
          {on ? <Good>{mine === 'waitlisted' ? "You're on the waitlist. We'll message you if a seat opens." : 'You have a seat.'}</Good> : p.registration_open && <Small>{p.seats_left ? plural(p.seats_left, 'seat') + ' left' : 'Full. You can join the waitlist.'}</Small>}
          <Oops>{error}</Oops>
          {id && on && <Acts><Btn small busy={busy} onClick={() => act(() => api.del(`/events/${id}/register`), 'Your seat is free for someone else')}>Give it up</Btn><Btn go href="/me/tickets">Show my ticket</Btn></Acts>}
          {id && !on && p.registration_open && ['approved', 'live'].includes(p.status) && <Acts><Btn go busy={busy} onClick={() => act(() => api.post(`/events/${id}/register`), 'Done. Your ticket is ready')}>{p.seats_left ? 'Get a seat' : 'Join the waitlist'}</Btn></Acts>}
          {!id && p.registration_open && <Acts><Btn go href={`/signin?next=/events/${p.id}`}>Sign in to get a seat</Btn></Acts>}
        </Panel>
        <Panel title="What's happening">
          {p.schedule.length ? <Rows>{p.schedule.map((s, i) => <Row key={i} lead={<Time>{time(s.starts_at)}</Time>} title={s.title} detail={[s.speaker, s.venue].filter(Boolean).join(', ')} end={s.status === 'live' ? <Tag is="ok">On now</Tag> : s.status === 'done' ? <Tag is="ok">Done</Tag> : null} />)}</Rows> : <None>{p.status === 'closed' ? 'No programme was kept for this one.' : "The programme isn't out yet."}</None>}
        </Panel>
        {!!jobs.data?.length && <OpenJobs id={id!} jobs={jobs.data} />}
      </>}
    </Screen>
  );
}

/** Small jobs anyone suitable can pick up without being asked. */
export function OpenJobs({ id, jobs }: { id: number; jobs: TaskOpen[] }) {
  const { act, error } = useAct();
  return (
    <Panel title="Lend a hand">
      <P>Small jobs you can take yourself.</P>
      <Rows>{jobs.map((j) => <Row key={j.id} lead={<Time>{time(j.starts_at)}</Time>} title={j.title} detail={j.why_not ? `Not for you: ${j.why_not}` : j.description || `Until ${timeFull(j.ends_at)}`}
        end={j.why_not ? null : <TextBtn onClick={() => act(() => api.post(`/events/${id}/open-jobs/${j.id}/take`), "It's yours. Find it under your shifts")}>Take it</TextBtn>} />)}</Rows>
      <Oops>{error}</Oops>
      <TextLink href="/me">My shifts</TextLink>
    </Panel>
  );
}
