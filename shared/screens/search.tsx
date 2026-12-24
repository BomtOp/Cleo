'use client';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Field, NameLink, None, Panel, Row, Rows, Small, Stack, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

type SearchOut = {
  q: string;
  clubs: { id: number; name: string; tagline: string }[];
  events: { id: number; name: string; status: string; slug: string }[];
  speakers: { id: number; event_id: number; name: string; organisation: string }[];
};

/** Global Quick Jump (Cmd/Ctrl+K) across clubs, events, and speakers. */
export default function QuickSearch() {
  const [q, setQ] = useState('');
  const read = useApi<SearchOut>(`/search?q=${encodeURIComponent(q)}`);
  const d = read.data;

  return (
    <Screen title="Quick Jump" needs={[read]}>
      <Stack>
        <Panel title="Find anything in Cleo">
          <Field label="Search clubs, events, or speakers" value={q} set={setQ} placeholder="Type a name, club, or speaker…" />
          <Small>Tip: Press ⌘K (or Ctrl+K) anywhere on the web app to open Quick Jump.</Small>
        </Panel>

        <Panel title="Events">
          {d?.events.length ? (
            <Rows>
              {d.events.map((e) => (
                <Row key={e.id} title={<NameLink href={`/events/${e.id}`}>{e.name}</NameLink>} end={<Tag is={e.status === 'live' ? 'ok' : 'time'}>{e.status}</Tag>} />
              ))}
            </Rows>
          ) : <None>No matching events.</None>}
        </Panel>
      </Stack>

      <Stack>
        <Panel title="Clubs">
          {d?.clubs.length ? (
            <Rows>
              {d.clubs.map((c) => (
                <Row key={c.id} title={<NameLink href={`/clubs/${c.id}`}>{c.name}</NameLink>} detail={c.tagline} />
              ))}
            </Rows>
          ) : <None>No matching clubs.</None>}
        </Panel>

        <Panel title="Speakers & guests">
          {d?.speakers.length ? (
            <Rows>
              {d.speakers.map((s) => (
                <Row key={s.id} title={<NameLink href={`/events/${s.event_id}/speakers`}>{s.name}</NameLink>} detail={s.organisation} />
              ))}
            </Rows>
          ) : <None>No matching speakers.</None>}
        </Panel>
      </Stack>
    </Screen>
  );
}
