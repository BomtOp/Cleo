'use client';
import { away, date, type Fun, guestTabs, plural, type PublicEvent, type TaskOpen, time, timeFull } from '@cleo/shared';
import { useState } from 'react';
import { Alarms, CheerBtn, Poster, Stamps } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, B, Big, Br, Btn, Field, Good, None, Oops, P, Panel, Pick, Picks, Row, Rows, Small, Stack, TextBtn, TextLink, Time } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';
import { Bring } from './bring';
import { Countdown } from './countdown';
import { Timetable } from './timetable';

/** The event as guests see it. `mine` is undefined when nobody is signed in. */
export function GuestEvent({ slug, id, mine }: { slug: string; id?: number; mine?: string | null }) {
  const e = useApi<PublicEvent>(`/public/events/${slug}`, 15000);
  const jobs = useApi<TaskOpen[]>(id ? `/events/${id}/open-jobs` : null);
  const fun = useApi<Fun>(id ? `/events/${id}/fun` : null, 15000);
  const { act, error, busy } = useAct();
  const p = e.data;
  const on = mine && mine !== 'cancelled';
  const inside = mine === 'confirmed';
  const now = p?.schedule.find((s) => s.status === 'live');
  const over = p && ['wrap_up', 'closed'].includes(p.status);
  return (
    <Screen title={p?.name ?? ''} needs={[e]} height={0} bare={!id} event={id && p ? { id, name: p.name, my_role: 'guest' } : undefined} tabs={id ? guestTabs(id) : undefined}>
      {p && <>
        <Alarms list={p.alerts} />
        <Stack>
          <Poster e={p} big />
          {fun.data && <Panel title="Your stamp card"><Stamps list={fun.data.stamps} /><Small>Cleo stamps these when they really happen.</Small></Panel>}
        </Stack>
        <Stack>
          <Panel title={p.status === 'live' ? "It's on now!" : over ? 'That was fun' : 'Are you in?'}>
            {p.status === 'approved' && <Countdown to={p.starts_at} />}
            <Big>{p.summary}</Big>
            <P><B>{date(p.starts_at)}, {timeFull(p.starts_at)} to {timeFull(p.ends_at)}</B><Br />By {p.club}.{p.going > 0 && ` ${plural(p.going, 'person', 'people')} ${p.status === 'closed' ? 'went' : 'going'}.`}{p.status === 'closed' && ` That was ${away(p.starts_at)}.`}</P>
            {on ? <Good>{mine === 'waitlisted' ? "You're on the waitlist. We'll message you if a seat opens." : 'You have a seat.'}</Good> : p.registration_open && !over && <Small>{p.seats_left ? plural(p.seats_left, 'seat') + ' left' : 'Full. You can join the waitlist.'}</Small>}
            <Oops>{error}</Oops>
            {id && on && !over && <Acts><Btn small busy={busy} onClick={() => act(() => api.del(`/events/${id}/register`), 'Your seat is free for someone else')}>Give it up</Btn><Btn go href="/me/tickets">Show my ticket</Btn></Acts>}
            {id && !on && p.registration_open && ['approved', 'live'].includes(p.status) && <Acts><Btn go busy={busy} onClick={() => act(() => api.post(`/events/${id}/register`), 'Done. Your ticket is ready')}>{p.seats_left ? 'Get a seat' : 'Join the waitlist'}</Btn></Acts>}
            {!id && p.registration_open && !over && <Acts><Btn go href={`/signin?next=/events/${p.id}`}>Sign in to get a seat</Btn></Acts>}
          </Panel>
          {id && fun.data && now && <Panel title="On stage now"><Big>{now.title}{now.speaker && `, ${now.speaker}`}</Big>
            {inside ? <CheerBtn key={now.id} total={fun.data.cheers[now.id]?.total ?? 0} left={50 - (fun.data.cheers[now.id]?.mine ?? 0)} send={(count) => api.post(`/events/${id}/schedule/${now.id}/cheer`, { count }).then(() => fun.mutate(), () => fun.mutate())} />
              : <Small>{`${fun.data.cheers[now.id]?.total ?? 0} cheers so far. Get a seat and add yours.`}</Small>}</Panel>}
          {id && fun.data && over && inside && <HowWasIt id={id} fun={fun.data} />}
          <Panel title="What's happening">{p.schedule.length ? <Timetable list={p.schedule} /> : <None>{p.status === 'closed' ? 'No programme was kept for this one.' : "The programme isn't out yet."}</None>}</Panel>
          {!over && <Bring id={p.id} list={p.bring} />}
          {id && !over && <Panel title="Going on your own?"><P>Find a few people to go with, and a place to meet them.</P><Acts><Btn href={`/events/${id}/squads`}>Find a squad</Btn></Acts></Panel>}
          {!!jobs.data?.length && <OpenJobs id={id!} jobs={jobs.data} />}
        </Stack>
      </>}
    </Screen>
  );
}

export const VIBES: [string, string][] = [['electric', 'Electric'], ['fun', 'Good fun'], ['chill', 'Chill'], ['meh', 'Meh']];
function HowWasIt({ id, fun }: { id: number; fun: Fun }) {
  const [vibe, setVibe] = useState(fun.vibe?.vibe ?? '');
  const [note, setNote] = useState(fun.vibe?.note ?? '');
  const { act, error, busy } = useAct();
  return <Panel title="How was it?"><Picks>{VIBES.map(([k, t]) => <Pick key={k} on={vibe === k} onClick={() => setVibe(k)} end={fun.vibes[k]}>{t}</Pick>)}</Picks>
    <Field label="One thing for next year's team (optional)" value={note} set={setNote} maxLength={300} hint="They see this without your name." />
    <Oops>{error}</Oops><Acts><Btn disabled={!vibe} busy={busy} onClick={() => act(() => api.put(`/events/${id}/vibe`, { vibe, note }), 'Thanks. That helps them')}>{fun.vibe ? 'Change it' : 'Send'}</Btn></Acts></Panel>;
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
