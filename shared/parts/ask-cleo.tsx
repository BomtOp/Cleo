import { type CleoSays } from '@cleo/shared';
import { useState } from 'react';
import { Bubble, Talk } from '@/components/fun';
import { Acts, Btn, Chips, Field, Form, Small, Submit } from '@/components/ui';
import { api } from '@/lib/data';

type Turn = { id: number; at: string; q?: string; a?: CleoSays; asked?: string; sent?: boolean; oops?: string };
const COMMON = ['Will there be food?', 'Is there a DJ night?', "What's the dress code?", 'Where do I stay?', 'How do I get there?', "What's the schedule?"];
let n = 1;
const turn = (t: Partial<Turn>): Turn => ({ id: n++, at: new Date().toISOString(), ...t });

/** A small chat. Cleo answers from what the organisers wrote and says so when she doesn't know. */
export function AskCleo({ slug, id, name }: { slug: string; id?: number; name: string }) {
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const say = (t: Partial<Turn>) => setTurns((old) => [...old, turn(t)]);
  async function ask(q: string) {
    if (busy || q.trim().length < 2) return;
    setBusy(true);
    setText('');
    say({ q });
    try { say({ a: await api.post<CleoSays>(id ? `/events/${id}/ask` : `/public/events/${slug}/ask`, { text: q }), asked: q }); } catch (e) { say({ oops: (e as Error).message }); setText(q); }
    setBusy(false);
  }
  async function pass(t: Turn) {
    try { await api.post(`/events/${id}/questions`, { text: t.asked }); setTurns((old) => old.map((x) => (x.id === t.id ? { ...x, sent: true } : x))); } catch (e) { say({ oops: (e as Error).message }); }
  }
  const left = COMMON.filter((c) => !turns.some((t) => t.q === c));
  return <>
    <Talk last={turns.length} short>
      <Bubble id={0} name="Cleo" at={turns[0]?.at ?? new Date().toISOString()}>{`Hi! Ask me anything about ${name}.`}</Bubble>
      {turns.map((t) => t.q ? <Bubble key={t.id} id={1} name="You" mine at={t.at}>{t.q}</Bubble>
        : t.oops ? <Bubble key={t.id} id={0} name="Cleo" at={t.at}>{t.oops}</Bubble>
        : t.a?.answer ? <Bubble key={t.id} id={0} name={t.a.by === 'claude' ? 'Cleo, using Claude' : 'Cleo'} at={t.at}>{t.a.answer}{t.a.source && <Small>{`${t.a.sure ? 'From' : 'My best guess, from'} ${t.a.source}`}</Small>}</Bubble>
        : <Bubble key={t.id} id={0} name="Cleo" at={t.at} loud>{t.sent ? "Asked. You'll get a message when they answer." : "I don't know that one, and I won't guess."}
          {!t.sent && (id ? <Acts><Btn small onClick={() => pass(t)}>Ask the organisers</Btn></Acts> : <Small>Sign in and I can ask the organisers for you.</Small>)}</Bubble>)}
    </Talk>
    {!!left.length && <Chips list={left.slice(0, turns.length ? 3 : 6)} on={[]} flip={ask} />}
    <Form submit={() => { ask(text); }}><Field label="Your question" value={text} set={setText} maxLength={300} autoComplete="off" placeholder="Can I bring a friend?" /><Acts><Submit busy={busy} disabled={text.trim().length < 2}>Ask Cleo</Submit></Acts></Form>
  </>;
}
