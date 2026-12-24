'use client';
import { away, plural, span, time, type EventDetail } from '@cleo/shared';
import { useMemo, useState } from 'react';
import type { Team } from './committee';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Field, fromLocal, Group, Links, More, MonthGrid, None, Oops, P, Pair, Panel, Row, Rows, Small, Stack, Switch, TextBtn, TextLink, Time, toLocal, valid } from '@/components/ui';
import { api, copy, openOut, site, useAct, useApi, useClub, useEvent, useMe } from '@/lib/data';
import { useQuery } from '@/lib/route';

type Entry = { id: number; place: string; resource_id: number | null; club_id: number | null; event_id: number | null; team_id: number | null };
type Item = { id: string; kind: string; title: string; starts_at: string; ends_at: string; detail: string; link: string; event_id: number | null; club: string; can_edit: boolean; note: string; entry?: Entry };
type Clash = { key: string; title: string; detail: string; link: string; ideas: string[]; event: { id: number; name: string } };
const NAMES: Record<string, string> = { event: 'Events', programme: 'Programme', shift: 'Shifts', meeting: 'Meetings', rehearsal: 'Rehearsals', deadline: 'Deadlines', booking: 'Bookings', academic: 'College dates', holiday: 'Holidays', other: 'Other' };
const VIEWS = ['Month', 'Week', 'Day', 'Next 60 days'];
const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const say = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
const on = (i: Item, d: Date) => +new Date(i.starts_at) < +plus(d, 1) && +new Date(i.ends_at) > +d;

/** One calendar in three places: everything you may see, one club's, or one event's. */
export function Calendar({ event: eventId, club: clubId }: { event?: number; club?: number }) {
  const me = useMe();
  const event = useEvent(eventId);
  const club = useClub(clubId);
  const asked = useQuery('team') ?? '';
  const inside = !!eventId && !!event.data && event.data.my_role !== 'guest';
  const teams = useApi<{ can_manage: boolean; teams: Team[] }>(inside && `/events/${eventId}/committee`);
  const [view, setView] = useState('Month');
  const [at, setAt] = useState(day0(new Date()));
  const [f, setF] = useState({ q: '', off: [] as string[], mine: false, team: asked });
  const [edit, setEdit] = useState<Item | null>(null);
  const [from, to] = view === 'Month' ? [new Date(at.getFullYear(), at.getMonth(), 1), new Date(at.getFullYear(), at.getMonth() + 1, 1)] : view === 'Week' ? [plus(at, -((at.getDay() + 6) % 7)), plus(at, 7 - ((at.getDay() + 6) % 7))] : view === 'Day' ? [at, plus(at, 1)] : [day0(new Date()), plus(new Date(), 60)];
  const scope = `${eventId ? `&event_id=${eventId}` : ''}${clubId ? `&club_id=${clubId}` : ''}${f.team ? `&team_id=${f.team}` : ''}${f.mine ? '&mine=true' : ''}`;
  const read = useApi<Item[]>(`/calendar?start=${from.toISOString()}&end=${to.toISOString()}${scope}`);
  const soon = useApi<Item[]>(`/calendar?start=${day0(new Date()).toISOString()}&end=${plus(new Date(), 45).toISOString()}${scope}`);
  const office = !eventId || ['lead', 'organiser', 'faculty'].includes(event.data?.my_role ?? '');
  const clashes = useApi<Clash[]>(!clubId && office && me.data && (!eventId || event.data) ? `/calendar/clashes${eventId ? `?event_id=${eventId}` : ''}` : null);
  const all = useMemo(() => read.data ?? [], [read.data]);
  const kinds = Object.keys(NAMES).filter((k) => all.some((i) => i.kind === k) || f.off.includes(k));
  const list = all.filter((i) => !f.off.includes(i.kind) && `${i.title} ${i.detail} ${i.club}`.toLowerCase().includes(f.q.trim().toLowerCase()));
  const next = soon.data?.find((i) => +new Date(i.starts_at) > Date.now() && !['holiday', 'academic', 'booking'].includes(i.kind));
  const move = (n: number) => setAt(view === 'Month' ? new Date(at.getFullYear(), at.getMonth() + n, 1) : plus(at, view === 'Week' ? 7 * n : n));
  const days = view === 'Month' || view === 'Day' ? [at] : Array.from({ length: view === 'Week' ? 7 : 60 }, (_, i) => plus(from, i));
  const manage = me.data?.campus_role === 'admin' && !eventId && !clubId ? 'campus' : eventId && (teams.data?.can_manage || teams.data?.teams.some((t) => t.mine)) ? 'event' : clubId && club.data?.my_role && club.data.my_role !== 'member' ? 'club' : null;
  const title = view === 'Month' ? from.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : view === 'Week' ? `${from.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} to ${plus(to, -1).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : view === 'Day' ? say(at) : 'Next 60 days';
  const shown = days.map((d) => ({ d, items: list.filter((i) => on(i, d)) })).filter((x) => view === 'Month' || view === 'Day' || x.items.length);
  return <Screen title={next ? `${next.title}, ${away(next.starts_at)}` : 'Nothing coming up'} event={event.data} club={club.data} needs={[me, ...(eventId ? [event] : []), ...(clubId ? [club] : [])]} scene={null} wide>
    <Stack>
      <Panel title={title}><Chips list={VIEWS} on={[view]} flip={setView} />
        {view === 'Month' && <MonthGrid blanks={(from.getDay() + 6) % 7} choose={(n) => setAt(new Date(from.getFullYear(), from.getMonth(), n))} days={Array.from({ length: Math.round((+to - +from) / 864e5) }, (_, i) => { const d = plus(from, i); const has = list.filter((x) => on(x, d));
          return { n: i + 1, today: +d === +day0(new Date()), on: +d === +at, count: has.length, kind: has.some((x) => x.kind === 'event') ? 'ev' : has.some((x) => x.kind === 'deadline') ? 'due' : has.some((x) => ['academic', 'holiday'].includes(x.kind)) ? 'ac' : '' }; })} />}
        {view !== 'Next 60 days' && <Links><TextBtn onClick={() => move(-1)}>Before</TextBtn><TextBtn onClick={() => setAt(day0(new Date()))}>Today</TextBtn><TextBtn onClick={() => move(1)}>After</TextBtn></Links>}
        {view === 'Month' && <Small>Blue has an event, pink a deadline, yellow a college date.</Small>}
        <Oops>{read.error?.message}</Oops></Panel>
      {read.data ? shown.length ? shown.map(({ d, items }) => <Panel key={+d} title={view === 'Day' ? `${plural(items.length, 'thing')} on` : say(d)}>{items.length ? <Rows>{items.map((i) => { const long = +new Date(i.ends_at) - +new Date(i.starts_at) > 20 * 36e5; return <Row key={i.id} lead={<Time>{long ? 'All day' : time(i.starts_at)}</Time>} title={i.link ? <TextLink href={i.link}>{i.title}</TextLink> : i.title}
        detail={[NAMES[i.kind].replace(/s$/, ''), !long && i.kind !== 'deadline' && span(i.starts_at, i.ends_at), i.detail, i.note].filter(Boolean).join('. ')} end={i.can_edit ? <TextBtn onClick={() => setEdit(i)}>Change</TextBtn> : null} />; })}</Rows> : <None>Nothing on this day.</None>}</Panel>) : <Panel><None>Nothing here with these choices.</None></Panel> : <Panel><None>Loading the dates.</None></Panel>}
    </Stack>
    <Stack>
      {next && <Panel title="Next up"><Big>{next.title}</Big><P>{`${away(next.starts_at)}. ${say(new Date(next.starts_at))}, ${span(next.starts_at, next.ends_at)}`}</P></Panel>}
      {!!clashes.data?.length && <Panel title={plural(clashes.data.length, 'clash', 'clashes')}><Rows>{clashes.data.slice(0, 8).map((c) => <Row key={c.key} title={<TextLink href={c.link}>{c.title}</TextLink>} detail={c.detail}>{c.ideas.map((i) => <Small key={i}>{i}.</Small>)}</Row>)}</Rows></Panel>}
      {office && !clubId && clashes.data && !clashes.data.length && <Panel title="No clashes"><None>Rooms, people and dates all fit together.</None></Panel>}
      <Panel title="Show"><Field label="Search" value={f.q} set={(q) => setF({ ...f, q })} placeholder="Sound check" /><Switch on={f.mine} set={(mine) => setF({ ...f, mine })}>Only what I have to be at</Switch>
        {!!teams.data?.teams.length && <Field label="Department" value={f.team} set={(team) => setF({ ...f, team })} options={[['', 'All of them'], ...teams.data.teams.map((t): [number, string] => [t.id, t.name])]} />}
        {kinds.length > 1 && <Group><Small>Tap a kind to hide it.</Small><Chips list={kinds.map((k) => NAMES[k])} on={kinds.filter((k) => !f.off.includes(k)).map((k) => NAMES[k])} flip={(n) => { const k = kinds.find((x) => NAMES[x] === n)!; setF({ ...f, off: f.off.includes(k) ? f.off.filter((x) => x !== k) : [...f.off, k] }); }} /></Group>}</Panel>
      {(manage || edit) && <Add key={edit?.id ?? 'new'} item={edit} close={() => setEdit(null)} kind={manage} at={at} event={event.data} clubId={clubId} teams={teams.data?.can_manage ? teams.data.teams : teams.data?.teams.filter((t) => t.mine) ?? []} whole={!!teams.data?.can_manage} />}
      <Feed />
    </Stack></Screen>;
}

function Add({ item, close, kind, at, event, clubId, teams, whole }: { item: Item | null; close: () => void; kind: string | null; at: Date; event?: EventDetail; clubId?: number; teams: Team[]; whole: boolean }) {
  const start = item?.starts_at ?? new Date(+at + 18 * 36e5).toISOString();
  const e = item?.entry;
  const campus = e ? !e.event_id && !e.club_id : kind === 'campus';
  const [f, setF] = useState({ kind: item?.kind ?? (campus ? 'academic' : 'meeting'), title: item?.title ?? '', place: e?.place ?? '', room: String(e?.resource_id ?? ''), team: String(e?.team_id ?? (whole ? '' : teams[0]?.id ?? '')), from: toLocal(start), to: toLocal(item?.ends_at ?? new Date(+new Date(start) + 36e5)) });
  const eventId = e ? e.event_id : event?.id ?? null;
  const rooms = useApi<{ resources: { id: number; name: string; kind: string }[] }>(!!eventId && `/events/${eventId}/resources`);
  const { act, error, busy } = useAct();
  const body = { kind: f.kind, title: f.title.trim(), place: f.place, resource_id: Number(f.room) || null, event_id: eventId, club_id: e ? e.club_id : clubId ?? null, team_id: Number(f.team) || null, starts_at: valid(f.from) ? fromLocal(f.from) : '', ends_at: valid(f.to) ? fromLocal(f.to) : '' };
  const ok = body.title.length > 1 && body.starts_at < body.ends_at;
  return <Panel title={item ? 'Change this date' : 'Add a date'}><Field label="Kind" value={f.kind} set={(k) => setF({ ...f, kind: k })} options={campus ? [['academic', 'Exams or college date'], ['holiday', 'Holiday'], ['other', 'Other']] : [['meeting', 'Meeting'], ['rehearsal', 'Rehearsal'], ['other', 'Other']]} />
    <Field label="What is it?" value={f.title} set={(title) => setF({ ...f, title })} maxLength={100} /><Pair><Field label="Starts" type="datetime-local" value={f.from} set={(v) => setF({ ...f, from: v })} /><Field label="Ends" type="datetime-local" value={f.to} set={(v) => setF({ ...f, to: v })} error={valid(f.from) && valid(f.to) && f.from >= f.to ? 'This has to be after the start' : undefined} /></Pair>
    {!campus && <>{!!rooms.data && <Field label="Room (optional)" value={f.room} set={(room) => setF({ ...f, room })} options={[['', 'Somewhere else'], ...rooms.data.resources.filter((r) => r.kind === 'venue').map((r): [number, string] => [r.id, r.name])]} />}{!f.room && <Field label="Where (optional)" value={f.place} set={(place) => setF({ ...f, place })} maxLength={100} />}
      {!!teams.length && <Field label="Who is it for?" value={f.team} set={(team) => setF({ ...f, team })} options={[...(whole ? [['', 'The whole committee'] as [string, string]] : []), ...teams.map((t): [number, string] => [t.id, t.name])]} />}</>}
    {!!eventId && <Small>They get a message now, and a reminder an hour before. Choosing a room checks for clashes but doesn't book it.</Small>}
    <Oops>{error}</Oops><Acts>{item && <Btn small onClick={close}>Cancel</Btn>}<Btn go busy={busy} disabled={!ok} onClick={() => act((key) => (e ? api.put(`/calendar/${e.id}`, body) : api.post('/calendar', body, key)), e ? 'Changed' : 'On the calendar').then((r) => { if (r) { close(); setF({ ...f, title: '' }); } })}>{item ? 'Save' : 'Add it'}</Btn></Acts>
    {e && <Acts><Btn busy={busy} onClick={() => act(() => api.del(`/calendar/${e.id}`), 'Called off').then((r) => r && close())}>Call it off</Btn></Acts>}</Panel>;
}

/** Your own dates in Google Calendar, Apple Calendar or Outlook. */
function Feed() {
  const { act, error, busy } = useAct();
  const get = async (fresh = false) => `${site()}/api${(await api.post<{ path: string }>(`/me/calendar-link${fresh ? '?fresh=true' : ''}`)).path}`;
  return <Panel title="In your own calendar"><P>Your shifts, meetings and events, kept up to date in the calendar you already use.</P><Oops>{error}</Oops>
    <Acts><Btn small busy={busy} onClick={() => act(() => get(), (url) => openOut(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url.replace(/^https?/, 'webcal'))}`))}>Google Calendar</Btn><Btn small busy={busy} onClick={() => act(() => get(), (url) => openOut(url))}>Save as a file</Btn></Acts>
    <More label="Other calendars"><TextBtn onClick={() => act(() => get(), (url) => copy(url, 'Link copied'))}>Copy the link</TextBtn><Small>Anyone with this link can read your dates, so keep it to yourself. If it got out, make a new one and the old one stops.</Small><TextBtn onClick={() => act(() => get(true), 'Old link closed. Copy the new one')}>Make a new link</TextBtn></More></Panel>;
}
export default function MyCalendar() { return <Calendar />; }
