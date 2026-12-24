'use client';
import { date, plural, ROLES, span, when } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Face, Meter, None, P, Panel, Row, Rows, Small, Stack, Tag, TextLink } from '@/components/ui';
import { openOut, useApi } from '@/lib/data';
import { useId } from '@/lib/route';

type Person = { id: number; name: string; photo: string; department: string; study_year: string; bio: string; campus_role: string; is_me: boolean; close: boolean; contact: { email: string; phone: string; roll_no: string } | null;
  skills: { name: string; verified: boolean }[]; clubs: { id: number; name: string; role: string }[]; club_posts: { title: string; club: string; responsibilities: string }[];
  posts: { id: number; title: string; event: { id: number; name: string; starts_at: string; status: string }; responsibilities: string; reports_to: string | null }[];
  tasks: { title: string; event: string; starts_at: string; ends_at: string; status: string }[]; history: { title: string; event: string; starts_at: string; ends_at: string; came: boolean }[]; attendance: { came: number; all: number } | null };

/** Anyone's profile. What it shows depends on whether you organise them. */
export default function PersonPage() {
  const read = useApi<Person>(`/people/${useId()}`);
  const p = read.data;
  return <Screen title={p?.name ?? ''} needs={[read]} scene={null}>{p && <>
    <Stack>
      <Panel><Rows><Row lead={<Face id={p.id} photo={p.photo} />} title={[p.department, p.study_year].filter(Boolean).join(', ') || ROLES[p.campus_role]} detail={p.contact?.roll_no && `Roll number ${p.contact.roll_no}`} /></Rows>{!!p.bio && <Big>{p.bio}</Big>}
        {p.contact ? <><P>{p.contact.email}</P>{!!p.contact.phone && <Acts><Btn small onClick={() => openOut(`tel:${p.contact!.phone.replace(/\s/g, '')}`)}>Call {p.contact.phone}</Btn></Acts>}</> : <Small>Their phone and email are only for the people organising them.</Small>}
        {p.is_me && <Acts><Btn small href="/me/profile">Change this</Btn></Acts>}</Panel>
      <Panel title="Places on committees">{p.posts.length + p.club_posts.length ? <Rows>{p.club_posts.map((c, i) => <Row key={`c${i}`} title={c.title} detail={c.club}>{!!c.responsibilities && <Small>{c.responsibilities}</Small>}</Row>)}
        {p.posts.map((x) => <Row key={x.id} title={x.title} detail={<><TextLink href={`/events/${x.event.id}`}>{x.event.name}</TextLink>{`, ${date(x.event.starts_at)}`}</>}>{!!x.reports_to && <Small>Answers to {x.reports_to}</Small>}{!!x.responsibilities && <Small>{x.responsibilities}</Small>}</Row>)}</Rows> : <None>No places yet.</None>}</Panel>
    </Stack>
    <Stack>
      {p.attendance && <Panel title="Turning up"><Meter part={p.attendance.came} of={p.attendance.all} label={`Came to ${p.attendance.came} of ${p.attendance.all} shifts`} /><P>{p.attendance.all ? `Came to ${p.attendance.came} of ${plural(p.attendance.all, 'shift')}.` : 'No shifts finished yet.'}</P>
        {!!p.tasks.length && <Rows>{p.tasks.map((t, i) => <Row key={i} title={t.title} detail={`${t.event}. ${when(t.starts_at)}`} end={<Tag is="ok">{t.status === 'active' ? 'On it now' : 'Coming up'}</Tag>} />)}</Rows>}
        {!!p.history.length && <Rows>{p.history.map((t, i) => <Row key={i} title={t.title} detail={`${t.event}. ${date(t.starts_at)}, ${span(t.starts_at, t.ends_at)}`} end={<Tag is={t.came ? 'ok' : 'bad'}>{t.came ? 'Came' : "Didn't"}</Tag>} />)}</Rows>}</Panel>}
      <Panel title="Clubs">{p.clubs.length ? <Rows>{p.clubs.map((c) => <Row key={c.id} title={<TextLink href={`/clubs/${c.id}`}>{c.name}</TextLink>} end={ROLES[c.role]} />)}</Rows> : <None>Not in a club.</None>}</Panel>
      <Panel title="Can do">{p.skills.length ? <Rows>{p.skills.map((s) => <Row key={s.name} title={s.name} end={s.verified ? <Tag is="ok">Checked</Tag> : null} />)}</Rows> : <None>Nothing listed.</None>}</Panel>
    </Stack></>}</Screen>;
}
