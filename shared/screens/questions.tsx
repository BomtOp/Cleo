'use client';
import { plural, type Question, type Questions } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Btn, Chips, Field, Form, More, None, Oops, Panel, Row, Rows, Small, Stack, Submit, TextBtn, TextLink } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const USUAL = ['Will food be provided?', 'What is the dress code?', 'Is there somewhere to stay?', 'Is there a bus or parking?', 'Can I bring a friend from another college?'];

/** Organisers answer once here, and Cleo tells everyone else who asks. */
export default function QuestionsPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Questions>(`/events/${id}/questions`, 15000);
  const [f, setF] = useState({ text: '', answer: '' });
  const { act, error, busy } = useAct();
  const q = read.data;
  return (
    <Screen title={q?.waiting.length ? `${plural(q.waiting.length, 'question')} for you` : 'Nothing to answer'} event={event.data} needs={[event, read]}>
      {q && <>
        <Stack>
          <Panel title="Cleo couldn't answer these">{q.waiting.length ? <Rows>{q.waiting.map((x, i) => <Waiting key={x.id} id={id} x={x} go={!i} manage={q.can_manage} />)}</Rows> : <None>All answered. New ones land here.</None>}</Panel>
          <Panel title="See it as a guest"><TextLink href={`/events/${id}/ask`}>Ask Cleo something</TextLink><Small>{q.claude ? 'Claude is on. It only gets this event\'s details and the question, never a name.' : "Cleo is matching words. Add a Claude key on the server and she'll handle harder questions too."}</Small></Panel>
        </Stack>
        <Stack>
          {q.can_manage && <Panel title="Tell Cleo before they ask"><Chips list={USUAL.filter((u) => !q.answered.some((a) => a.text === u))} on={[f.text]} flip={(text) => setF({ ...f, text })} />
            <Form submit={() => { act(() => api.post(`/events/${id}/faq`, f), 'Cleo knows that now').then((r) => r && setF({ text: '', answer: '' })); }}><Field label="Question" value={f.text} set={(text) => setF({ ...f, text })} required minLength={3} maxLength={300} /><Field label="Answer" area value={f.answer} set={(answer) => setF({ ...f, answer })} required maxLength={600} /><Oops>{error}</Oops><Acts><Submit busy={busy}>Teach Cleo</Submit></Acts></Form></Panel>}
          <Panel title="Cleo knows these">{q.answered.length ? <Rows>{q.answered.map((x) => <Known key={x.id} id={id} x={x} manage={q.can_manage} />)}</Rows> : <None>Nothing yet.</None>}</Panel>
        </Stack>
      </>}
    </Screen>
  );
}

function Waiting({ id, x, go, manage }: { id: number; x: Question; go: boolean; manage: boolean }) {
  const [answer, setAnswer] = useState('');
  const { act, error, busy } = useAct();
  return <Row title={x.text} detail={`${plural(x.people, 'person wants', 'people want')} to know`}>{manage && <Form submit={() => { act(() => api.put(`/events/${id}/questions/${x.id}`, { answer }), 'Everyone who asked has been told'); }}>
    <Field label="Your answer" area value={answer} set={setAnswer} required maxLength={600} /><Oops>{error}</Oops><Acts><Btn small onClick={() => act(() => api.del(`/events/${id}/questions/${x.id}`), 'Removed')}>Remove</Btn><Submit go={go} busy={busy}>Answer</Submit></Acts></Form>}</Row>;
}
function Known({ id, x, manage }: { id: number; x: Question; manage: boolean }) {
  const [answer, setAnswer] = useState<string | null>(null);
  const { act, error, busy } = useAct();
  return <Row title={x.text} detail={x.answer} end={manage && answer === null && <TextBtn onClick={() => setAnswer(x.answer)}>Change</TextBtn>}>
    {answer !== null && <Form submit={() => { act(() => api.put(`/events/${id}/questions/${x.id}`, { answer }), 'Changed').then((r) => r && setAnswer(null)); }}><Field label="Answer" area value={answer} set={setAnswer} required maxLength={600} /><Oops>{error}</Oops><Acts><Btn small onClick={() => act(() => api.del(`/events/${id}/questions/${x.id}`), 'Cleo forgot that one')}>Remove</Btn><Submit busy={busy}>Save</Submit></Acts></Form>}</Row>;
}
