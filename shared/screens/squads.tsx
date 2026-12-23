'use client';
import { type Album, guestTabs, plural, type Squad } from '@cleo/shared';
import { useState } from 'react';
import { Elsewhere } from '../parts/share';
import { Crowd, Screen } from '@/components/screen';
import { Acts, Big, Btn, Face, Field, Form, None, Oops, Panel, Row, Rows, Small, Stack, Submit, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

/** For people who'd come if they had someone to come with. */
export default function Squads() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Squad[]>(`/events/${id}/squads`, 15000);
  const album = useApi<Album>(`/events/${id}/album`); // says whether this person has a seat
  const [name, setName] = useState('');
  const [meet, setMeet] = useState('');
  const [size, setSize] = useState('5');
  const { act, error, busy } = useAct();
  const all = read.data ?? [];
  const mine = all.find((s) => s.mine);
  const others = all.filter((s) => !s.mine);
  const join = album.data?.can_add && !mine;
  const on = ['approved', 'live'].includes(event.data?.status ?? '');
  return (
    <Screen title={mine ? mine.name : 'Find your squad'} event={event.data} needs={[event, read, album]} tabs={event.data?.my_role === 'guest' ? guestTabs(id) : undefined}
      scene={mine && <Crowd people={mine.people.map((p) => ({ id: p.id, name: p.name }))} />}>
      <Stack>
        {mine ? <Panel title="Your squad"><Big>{`Meet here: ${mine.meet}`}</Big><Rows>{mine.people.map((p) => <Row key={p.id} lead={<Face id={p.id} />} title={p.name}><Elsewhere handles={p.handles} /></Row>)}</Rows><Small>{mine.count < mine.size ? `${plural(mine.size - mine.count, 'place')} left.` : "You're full."}</Small><Oops>{error}</Oops>
          <TextBtn onClick={() => act(() => api.post(`/events/${id}/squads/leave`), `You left ${mine.name}`)}>Leave this squad</TextBtn></Panel>
          : !album.data?.can_add ? <Panel title="Going on your own?"><Big>Get a seat first, then join a few people who are going too.</Big><Acts><Btn go href={`/events/${id}`}>Get a seat</Btn></Acts></Panel>
          : on && <Panel title="Start your own"><Form submit={() => { act((key) => api.post(`/events/${id}/squads`, { name, meet, size: Number(size) }, key), "It's up. We'll tell you when someone joins"); }}>
            <Field label="Name your squad" value={name} set={setName} required minLength={2} maxLength={40} placeholder="Front row people" />
            <Field label="Where do you meet?" value={meet} set={setMeet} required minLength={3} maxLength={120} hint="Pick somewhere open and easy to find." />
            <Field label="How many of you?" value={size} set={setSize} options={[2, 3, 4, 5, 6, 7, 8].map((n) => [n, String(n)])} />
            <Oops>{error}</Oops><Acts><Submit go={!others.length} busy={busy}>Start it</Submit></Acts></Form></Panel>}
      </Stack>
      <Panel title={mine ? 'Other squads' : 'Squads you can join'}>
        {others.length ? <Rows>{others.map((s, i) => <Row key={s.id} title={s.name} detail={`${s.meet}. ${s.count} of ${s.size} in`} end={s.count >= s.size ? 'Full' : join && on ? <Btn small go={!i} busy={busy} onClick={() => act(() => api.post(`/events/${id}/squads/${s.id}/join`), `You're in ${s.name}`)}>Join</Btn> : plural(s.size - s.count, 'place')} />)}</Rows> : <None>No squads yet.</None>}
        <Small>You see names once you're in. Everyone here has a seat at the event.</Small>
      </Panel>
    </Screen>
  );
}
