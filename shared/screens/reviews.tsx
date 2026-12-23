'use client';
import { type Fun, guestTabs, type Review, type Reviews } from '@cleo/shared';
import { useState } from 'react';
import { howMany, ReviewList } from '../parts/review-list';
import { Stars } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Good, Meter, More, None, Oops, Panel, Pick, Picks, Row, Rows, Small, Stack, Submit, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const WORDS = ['', 'Not for me', 'It was okay', 'Good', 'Really good', 'Best one yet'];
const VIBES: [string, string][] = [['electric', 'Electric'], ['fun', 'Good fun'], ['chill', 'Chill'], ['meh', 'Meh']];

export default function ReviewsPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Reviews>(`/events/${id}/reviews`);
  const d = read.data;
  const guest = event.data?.my_role === 'guest';
  return (
    <Screen title={d?.count ? `${d.average} out of 5` : 'Reviews'} event={event.data} needs={[event, read]} height={0} tabs={guest ? guestTabs(id) : undefined}>
      {d && <>
        <Stack>
          {!d.why_not ? <Write key={d.mine?.id ?? 0} id={id} mine={d.mine} /> : <Panel title="Your stars"><Big>{d.why_not}</Big></Panel>}
          {!!d.count && <Panel title="How people rated it"><Stars n={d.average!} big /><Small>{howMany(d)}</Small>
            <Rows>{d.spread.map((n, i) => <Row key={i} lead={`${5 - i} ★`} title={<Meter part={n} of={d.count} label={`${n} gave ${5 - i} stars`} />} end={String(n)} />)}</Rows></Panel>}
          {!!d.club.count && <Panel title={`${d.club.name} before this`}><Stars n={d.club.average!} big /><Small>{`${howMany(d.club)} of their other events.`}</Small></Panel>}
          {!d.why_not && <Whisper id={id} />}
        </Stack>
        <Panel title="What people said">
          {d.reviews.length ? <ReviewList list={d.reviews} club={d.club.name} tools={(r) => <Tools r={r} d={d} />} /> : <None>No reviews yet.</None>}
          <Small>Only people who went can review, once each. Organisers can answer a review but can't hide it.</Small>
        </Panel>
      </>}
    </Screen>
  );
}

function Write({ id, mine }: { id: number; mine: Review | null }) {
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [text, setText] = useState(mine?.text ?? '');
  const { act, error, busy } = useAct();
  return <Panel title={mine ? 'Your review' : 'How was it?'}>
    {mine?.hidden && <Oops>People reported this one, so it's hidden until the campus office has read it.</Oops>}
    <Form submit={() => { if (stars) act(() => api.put(`/events/${id}/review`, { stars, text }), mine ? 'Changed' : 'Thanks. That helps the next person decide'); }}>
      <Stars n={stars} pick={setStars} /><Big>{WORDS[stars] || 'Tap a star.'}</Big>
      <Field label="Tell the next person (optional)" area value={text} set={setText} maxLength={600} placeholder="What was worth it, and what wasn't?" hint="Your name shows on campus. Outside, only your first name does." />
      <Oops>{error}</Oops><Acts>{mine && !mine.hidden && <Btn small busy={busy} onClick={() => act(() => api.del(`/events/${id}/review`), 'Gone')}>Delete it</Btn>}<Submit go busy={busy} disabled={!stars || (stars === mine?.stars && text === mine?.text)}>{mine ? 'Change it' : 'Post it'}</Submit></Acts></Form></Panel>;
}

/** A private word to the team, next to the public stars. */
function Whisper({ id }: { id: number }) {
  const { data } = useApi<Fun>(`/events/${id}/fun`);
  return data ? <Note id={id} fun={data} /> : null;
}
function Note({ id, fun }: { id: number; fun: Fun }) {
  const [vibe, setVibe] = useState(fun.vibe?.vibe ?? '');
  const [note, setNote] = useState(fun.vibe?.note ?? '');
  const { act, error, busy } = useAct();
  return <Panel title="Just for the team"><Picks>{VIBES.map(([k, t]) => <Pick key={k} on={vibe === k} onClick={() => setVibe(k)} end={fun.vibes[k]}>{t}</Pick>)}</Picks>
    <Field label="One thing for next year (optional)" value={note} set={setNote} maxLength={300} hint="Only the organisers see this, without your name." />
    <Oops>{error}</Oops><Acts><Btn disabled={!vibe} busy={busy} onClick={() => act(() => api.put(`/events/${id}/vibe`, { vibe, note }), 'Thanks. That helps them')}>{fun.vibe ? 'Change it' : 'Send'}</Btn></Acts></Panel>;
}

function Tools({ r, d }: { r: Review; d: Reviews }) {
  const [reply, setReply] = useState(r.reply);
  const { act, error, busy } = useAct();
  return <>
    {d.can_reply && <More label={r.reply ? 'Change your reply' : 'Reply'}><Field label="Your reply" area value={reply} set={setReply} maxLength={400} hint="Everyone can read it." /><Acts><Btn small busy={busy} disabled={reply === r.reply} onClick={() => act(() => api.put(`/reviews/${r.id}/reply`, { text: reply }), 'They can see your reply')}>Send the reply</Btn></Acts></More>}
    {d.can_judge && !!(r.reports || r.hidden) && <><Small>{`Reported ${r.reports} times.${r.hidden ? ' Hidden now.' : ''}`}</Small><Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/reviews/${r.id}/judge?keep=false`), 'Hidden')}>Hide it</Btn><Btn small busy={busy} onClick={() => act(() => api.post(`/reviews/${r.id}/judge?keep=true`), 'It stays')}>It's fair, keep it</Btn></Acts></>}
    {!r.mine && !d.can_judge && (r.reported ? <Good>You reported this.</Good> : <TextBtn onClick={() => act(() => api.post(`/reviews/${r.id}/report`), 'Reported. Three reports send it to the campus office')}>Report</TextBtn>)}<Oops>{error}</Oops></>;
}
