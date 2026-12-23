'use client';
import { guestTabs, type Idea, type Ideas, plural, status } from '@cleo/shared';
import { useState } from 'react';
import { IdeaCard, Pile, Votes } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Swipe } from '@/components/swipe';
import { Acts, Big, Btn, Field, Form, Good, More, None, Oops, P, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

/** Swipe to decide: people say what they want, everyone swipes, and the best supported ideas rise to the top. */
export default function IdeasPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Ideas>(`/events/${id}/ideas`, 20000);
  const d = read.data;
  const guest = event.data?.my_role === 'guest';
  const top = d?.ranked.filter((i) => !i.hidden) ?? [];
  return (
    <Screen title={d?.prompt || 'What do you want?'} event={event.data} needs={[event, read]} height={0} tabs={guest ? guestTabs(id) : undefined}
      empty={d && !d.open && !d.can_manage && !d.ranked.length && { title: 'The box is closed', say: 'The organisers can open a suggestion box before the event. Look again later.' }}>
      {d && <>
        <Stack>
          <Deck id={id} d={d} />
          {d.open && <Suggest id={id} left={d.left} />}
        </Stack>
        <Stack>
          <Panel title={d.can_manage ? 'What people want' : 'The favourites'}>
            {top.length ? <><Small>{`${plural(d.people, 'person has', 'people have')} swiped so far.`}</Small><Rows>{d.ranked.map((i, n) => <Ranked key={i.id} i={i} place={n + 1} d={d} />)}</Rows></>
              : d.deck.length ? <None>{`Swipe through the ${plural(d.deck.length, 'card')} first. Then you'll see what everyone else picked.`}</None> : <None>No ideas yet. Be the first.</None>}
          </Panel>
          {d.can_manage && <Box id={id} d={d} />}
        </Stack>
      </>}
    </Screen>
  );
}

function Deck({ id, d }: { id: number; d: Ideas }) {
  // Cards leave the pile as soon as they're answered, so there's no wait between swipes.
  const [done, setDone] = useState<number[]>([]);
  const [last, setLast] = useState<{ id: number; text: string } | null>(null);
  const { act, error } = useAct();
  const left = d.deck.filter((c) => !done.includes(c.id));
  const card = left[0];
  const answer = async (up: boolean) => {
    const it = card;
    try { await api.put(`/ideas/${it.id}/vote`, { up }); } catch (e) { toast((e as Error).message); return undefined; }
    setLast(it);
    setDone((old) => [...old, it.id]);
    if (left.length === 1) act(() => Promise.resolve(true));
    return true;
  };
  const back = () => last && act(() => api.del(`/ideas/${last.id}/vote`), () => { setDone((old) => old.filter((x) => x !== last.id)); setLast(null); });
  if (!d.open) return <Panel title="Voting is over"><Big>Thanks for the ideas. The ones that are happening have a tick.</Big></Panel>;
  if (!card) return <Panel title={d.swiped ? "That's all of them" : 'Nothing to swipe yet'}><Big>{d.swiped ? `You've had your say on ${plural(d.swiped, 'idea')}. We'll tell you if one you liked is happening.` : 'Add the first idea and let everyone else decide.'}</Big>{last && <TextBtn onClick={back}>Undo the last one</TextBtn>}<Oops>{error}</Oops></Panel>;
  return <Panel title="Swipe to decide">
    <Pile more={left.length > 1}><Swipe key={card.id} answer={answer} yes="Yes!" no="Nah"><IdeaCard text={card.text} /></Swipe></Pile>
    <Acts><Btn onClick={() => { answer(false); }}>Nah</Btn><Btn go onClick={() => { answer(true); }}>Yes, do it</Btn></Acts>
    <Small>{`${left.length} to go. Right for yes, left for no.`}</Small>
    {last && <TextBtn onClick={back}>Undo the last one</TextBtn>}
    <TextBtn onClick={() => act(() => api.post(`/ideas/${card.id}/report`), "Thanks. If others agree, it goes")}>This one isn't okay</TextBtn><Oops>{error}</Oops>
  </Panel>;
}

function Suggest({ id, left }: { id: number; left: number }) {
  const [text, setText] = useState('');
  const { act, error, busy } = useAct();
  if (left < 1) return <Panel title="Your ideas"><P>That's five from you. Now it's up to everyone else.</P></Panel>;
  return <Panel title="Got an idea?"><Form submit={() => { act((key) => api.post(`/events/${id}/ideas`, { text }, key), "It's in the pile for everyone to swipe").then((r) => r && setText('')); }}>
    <Field label="What would make it better?" value={text} set={setText} required minLength={4} maxLength={140} placeholder="A late night DJ set" hint="Only the organisers can see whose idea it was." />
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Suggest it</Submit></Acts></Form></Panel>;
}

function Ranked({ i, place, d }: { i: Idea; place: number; d: Ideas }) {
  const { act, error, busy } = useAct();
  const [reply, setReply] = useState(i.reply);
  const [is, word] = status('other', i.status);
  const decide = (body: Partial<Pick<Idea, 'status' | 'reply' | 'hidden'>>, said: string) => act(() => api.post(`/ideas/${i.id}/decide`, { status: i.status, reply, hidden: !!i.hidden, ...body }), said);
  return <Row lead={`${place}`} title={i.text} later={i.hidden} detail={d.can_manage ? `${i.by}${i.reports ? `. Reported ${plural(i.reports, 'time')}` : ''}${i.hidden ? '. Hidden' : ''}` : i.mine ? 'Your idea' : i.my_vote === null ? undefined : i.my_vote ? 'You said yes' : 'You said no'} end={i.status !== 'open' && <Tag is={is}>{word}</Tag>}>
    <Votes up={i.up} down={i.down} />
    {!!i.reply && <Small>{`The organisers: ${i.reply}`}</Small>}
    {d.can_manage && <More label="Answer this">
      <Field label="A word back (optional)" value={reply} set={setReply} maxLength={200} placeholder="Booked for 9 PM" /><Oops>{error}</Oops>
      <Acts><Btn small busy={busy} onClick={() => decide({ status: 'no' }, 'They can see your answer')}>Not this time</Btn><Btn small busy={busy} onClick={() => decide({ status: 'planned' }, 'Everyone who wanted it has been told')}>We're doing it</Btn></Acts>
      {i.status !== 'open' && <TextBtn onClick={() => decide({ status: 'open' }, 'Back in the pile')}>Put it back to the vote</TextBtn>}
      <TextBtn onClick={() => decide({ hidden: !i.hidden }, i.hidden ? 'Everyone can see it again' : 'Hidden from guests')}>{i.hidden ? 'Show it again' : 'Hide it, it breaks the rules'}</TextBtn></More>}
  </Row>;
}

function Box({ id, d }: { id: number; d: Ideas }) {
  const [prompt, setPrompt] = useState(d.prompt);
  const { act, error, busy } = useAct();
  const save = (open: boolean, said: string) => act(() => api.put(`/events/${id}/ideas/box`, { open, prompt }), said);
  return <Panel title="Your suggestion box"><Switch on={d.open} set={(on) => save(on, on ? "It's open. Guests can swipe now" : 'Closed. The ranking stays')} note="Guests see it on the event's page">Open to everyone</Switch>
    <Form submit={() => { save(d.open, 'Saved'); }}><Field label="What are you asking them?" value={prompt} set={setPrompt} maxLength={140} placeholder="What should happen after dinner?" /><Oops>{error}</Oops><Acts><Submit busy={busy} disabled={prompt === d.prompt}>Save the question</Submit></Acts></Form>
    <Good>Your swipes count the same as everyone else's.</Good></Panel>;
}
