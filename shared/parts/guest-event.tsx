'use client';
import { type Alert, away, date, type Fun, plural, type PublicEvent, rupees, type TaskOpen, type Ticket, time, timeFull } from '@cleo/shared';
import { useState } from 'react';
import { Alarms, CheerBtn, Logo, Logos, OutLink, Poster, Stamps, Stars } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, B, Big, Br, Btn, Flex, Good, Links, None, Oops, P, Panel, Row, Rows, Small, Stack, Tag, TextBtn, TextLink, Time } from '@/components/ui';
import { api, toast, useAct, useApi, useMe } from '@/lib/data';
import { useGo } from '@/lib/route';
import { AskCleo } from './ask-cleo';
import { Bring } from './bring';
import { useClock } from './clock';
import { Countdown } from './countdown';
import { howMany, ReviewList } from './review-list';
import { ShareEvent, useCameBy } from './share';
import { Shop } from './shop';
import { SpeakerRows } from './speakers';
import { Timetable } from './timetable';

/** The event as guests see it. `mine` is undefined when nobody is signed in. */
export function GuestEvent({ slug, id, mine }: { slug: string; id?: number; mine?: string | null }) {
  const e = useApi<PublicEvent>(`/public/events/${slug}`, 15000);
  const jobs = useApi<TaskOpen[]>(id ? `/events/${id}/open-jobs` : null);
  const fun = useApi<Fun>(id ? `/events/${id}/fun` : null, 15000);
  // Signed in, people also see the messages meant for their group.
  const alerts = useApi<Alert[]>(id ? `/events/${id}/alerts` : null, 15000);
  const thanks = useApi<{ id: number; name: string; logo: string; link: string }[]>(`/public/events/${slug}/thanks`).data;
  const { act, error, busy } = useAct();
  const go = useGo();
  const me = useMe();
  const by = useCameBy(slug || undefined);
  const held = useApi<Ticket[]>(id && mine === 'held' ? '/me/tickets' : null).data?.find((t) => t.event.id === id)?.payment;
  const clock = useClock(held?.holds_until);
  const p = e.data;
  const seat = () => act(() => api.post<Ticket>(`/events/${id}/register${by ? `?by=${encodeURIComponent(by)}` : ''}`), (t) => { if (t.status === 'held' && t.payment) go.push(`/me/payments/${t.payment.id}`); else toast(t.status === 'waitlisted' ? "You're on the waitlist" : 'Done. Your ticket is ready'); });
  const on = mine && mine !== 'cancelled';
  const inside = mine === 'confirmed';
  const now = p?.schedule.find((s) => s.status === 'live');
  const over = p && ['wrap_up', 'closed'].includes(p.status);
  return (
    <Screen title={p?.name ?? ''} needs={[e]} height={0} bare={!id} event={id && p ? { id, name: p.name, my_role: 'guest' } : undefined}>
      {p && <>
        <Alarms list={alerts.data ?? p.alerts} />
        <Poster e={p} big />
        <Stack>
          <Panel title={p.status === 'live' ? "It's on now!" : over ? 'That was fun' : 'Are you in?'}>
            {p.status === 'approved' && <Countdown to={p.starts_at} />}
            <Big>{p.summary}</Big>
            <P><B>{date(p.starts_at)}, {timeFull(p.starts_at)} to {timeFull(p.ends_at)}</B><Br />By {p.club}.{p.going > 0 && ` ${plural(p.going, 'person', 'people')} ${p.status === 'closed' ? 'went' : 'going'}.`}{p.status === 'closed' && ` That was ${away(p.starts_at)}.`}</P>
            {!!p.club_rating.count && !over && <Rows><Row title={<Stars n={p.club_rating.average!} />} detail={`${p.club}'s other events: ${howMany(p.club_rating)}`} /></Rows>}
            {mine === 'held' ? <Good>{clock ? `Your seat is held for ${clock}. Pay to keep it.` : 'Your seat is held. Pay to keep it.'}</Good> : on ? <Good>{mine === 'waitlisted' ? "You're on the waitlist. We'll message you if a seat opens." : 'You have a seat.'}</Good> : p.registration_open && !over && <Small>{`${p.price ? `${rupees(p.price)} each. ` : 'Free. '}${p.seats_left ? `${plural(p.seats_left, 'seat')} left` : 'Full, but you can join the waitlist.'}`}</Small>}
            <Oops>{error}</Oops>
            {id && on && !over && <Acts><Btn small busy={busy} onClick={() => act(() => api.del(`/events/${id}/register`), 'Your seat is free for someone else')}>Give it up</Btn>{mine === 'held' ? <Btn go disabled={!held} href={held ? `/me/payments/${held.id}` : undefined}>{`Pay ${rupees(p.price)}`}</Btn> : <Btn go href="/me/tickets">Show my ticket</Btn>}</Acts>}
            {id && !on && p.registration_open && ['approved', 'live'].includes(p.status) && <Acts><Btn go busy={busy} onClick={seat}>{!p.seats_left ? 'Join the waitlist' : p.price ? `Get a seat, ${rupees(p.price)}` : 'Get a seat'}</Btn></Acts>}
            {!id && p.registration_open && !over && <Acts><Btn go href={me.data ? `/events/${p.id}` : `/signin?next=/events/${p.id}`}>{me.data ? 'Get a seat' : 'Sign in to get a seat'}</Btn></Acts>}
          </Panel>
          {id && fun.data && now && <Panel title="On stage now"><Big>{now.title}{now.speaker && `, ${now.speaker}`}</Big>
            {inside ? <CheerBtn key={now.id} total={fun.data.cheers[now.id]?.total ?? 0} left={50 - (fun.data.cheers[now.id]?.mine ?? 0)} send={(count) => api.post(`/events/${id}/schedule/${now.id}/cheer`, { count }).then(() => fun.mutate(), () => fun.mutate())} />
              : <Small>{`${fun.data.cheers[now.id]?.total ?? 0} cheers so far. Get a seat and add yours.`}</Small>}</Panel>}
          {over && <Panel title="How it went">{p.rating.count ? <><Stars n={p.rating.average!} big /><Small>{howMany(p.rating)}</Small></> : <None>No reviews yet.</None>}
            {!!p.reviews.length && <ReviewList list={p.reviews} club={p.club} />}{id && <Acts><Btn go={inside} href={`/events/${id}/reviews`}>{inside ? 'Rate it' : 'Read the reviews'}</Btn></Acts>}</Panel>}
          {id && p.ideas_open && <Panel title="Swipe to decide"><Big>What should happen here? Swipe on ideas and add your own.</Big><Acts><Btn href={`/events/${id}/ideas`}>Open the box</Btn></Acts></Panel>}
          {!!p.speakers.length && <Panel title="Who's coming"><SpeakerRows list={p.speakers} /></Panel>}
          {!!thanks?.length && <Panel title="Thanks to"><Logos>{thanks.map((t) => <Logo key={t.id} photo={t.logo} name={t.name} />)}</Logos>{thanks.some((t) => t.link) && <Links>{thanks.filter((t) => t.link).map((t) => <OutLink key={t.id} href={t.link}>{t.name}</OutLink>)}</Links>}</Panel>}
          <Panel title="What's happening">{p.schedule.length ? id ? <Picked id={id} list={p.schedule} /> : <Timetable list={p.schedule} /> : <None>{p.status === 'closed' ? 'No programme was kept for this one.' : "The programme isn't out yet."}</None>}</Panel>
          {!over && !id && <Panel title="Ask Cleo"><AskCleo slug={slug} name={p.name} /></Panel>}
          {!over && id && <Panel title="Got a question?"><P>Food, dress code, how to get there. Cleo answers straight away.</P><Acts><Btn href={`/events/${id}/ask`}>Ask Cleo</Btn></Acts></Panel>}
          {id && !over && <Shop id={id} quiet />}
          {!over && <ShareEvent e={{ ...p, slug }} signedIn={!!id} />}
          {!over && <Bring id={p.id} list={p.bring} />}
          {fun.data && <Panel title="Your stamp card"><Stamps list={fun.data.stamps} /><Small>Cleo stamps these when they really happen.</Small></Panel>}
          {id && !over && <Panel title="Going on your own?"><P>Find a few people to go with, and a place to meet them.</P><Acts><Btn href={`/events/${id}/squads`}>Find a squad</Btn></Acts></Panel>}
          {!!jobs.data?.length && <OpenJobs id={id!} jobs={jobs.data} />}
        </Stack>
      </>}
    </Screen>
  );
}

/** The timetable, where people can save the parts they don't want to miss. */
function Picked({ id, list }: { id: number; list: PublicEvent['schedule'] }) {
  const saved = useApi<{ bookmarked_ids: number[] }>(`/events/${id}/my-schedule`);
  const { act, error } = useAct();
  const [only, setOnly] = useState(false);
  const mine = saved.data?.bookmarked_ids ?? [];
  const shown = only ? list.filter((i) => mine.includes(i.id)) : list;
  return <>
    <Timetable list={shown.length ? shown : list} end={(i) => <Flex>{i.status === 'live' && <Tag is="ok">On now</Tag>}
      {i.status !== 'done' && <TextBtn onClick={() => act(() => api.post<{ bookmarked: boolean }>(`/events/${id}/schedule/${i.id}/bookmark`), (r) => (r.bookmarked ? `${i.title} is saved` : `${i.title} is off your list`))}>{mine.includes(i.id) ? 'Saved' : 'Save'}</TextBtn>}</Flex>} detail={(i) => [i.speaker, i.venue].filter(Boolean).join(', ')} />
    <Oops>{error}</Oops>
    {!!mine.length && <TextBtn onClick={() => setOnly(!only)}>{only ? 'Show everything' : `Show only my ${mine.length}`}</TextBtn>}
  </>;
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
