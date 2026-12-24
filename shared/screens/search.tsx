'use client';
import { status } from '@cleo/shared';
import { useEffect, useState } from 'react';
import { Screen } from '@/components/screen';
import { Field, NameLink, None, Oops, Panel, Row, Rows, Small, Stack, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

type Found = {
  q: string;
  clubs: { id: number; name: string; tagline: string }[];
  events: { id: number; name: string; status: string; slug: string }[];
  speakers: { id: number; event_id: number; name: string; organisation: string }[];
};

/** Clubs, events and speakers, from one box. */
export default function Search() {
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const read = useApi<Found>(`/search?q=${encodeURIComponent(asked)}`);
  // The last answer stays up while the next one loads, so the box never disappears under someone's fingers.
  const [d, setD] = useState<Found>();
  useEffect(() => { if (read.data) setD(read.data); }, [read.data]);
  useEffect(() => { const t = setTimeout(() => setAsked(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const nothing = d && !d.clubs.length && !d.events.length && !d.speakers.length;
  return (
    <Screen title="Search">
      <Panel title="What are you looking for?">
        <Field label="A club, an event or a speaker" value={q} set={setQ} maxLength={80} autoComplete="off" />
        <Small>On a computer, ⌘K or Ctrl+K opens this from any page.</Small>
        <Oops>{read.error?.message}</Oops>
        {nothing && <None>{`Nothing matches “${d.q}”.`}</None>}
      </Panel>
      {d && !nothing && <Stack>
        {!!d.events.length && <Panel title="Events"><Rows>{d.events.map((e) => { const [is, word] = status('event', e.status); return <Row key={e.id} title={<NameLink href={`/events/${e.id}`}>{e.name}</NameLink>} end={<Tag is={is}>{word}</Tag>} />; })}</Rows></Panel>}
        {!!d.clubs.length && <Panel title="Clubs"><Rows>{d.clubs.map((c) => <Row key={c.id} title={<NameLink href={`/clubs/${c.id}`}>{c.name}</NameLink>} detail={c.tagline} />)}</Rows></Panel>}
        {!!d.speakers.length && <Panel title="Speakers"><Rows>{d.speakers.map((s) => <Row key={s.id} title={<NameLink href={`/events/${s.event_id}`}>{s.name}</NameLink>} detail={s.organisation} />)}</Rows></Panel>}
      </Stack>}
    </Screen>
  );
}
