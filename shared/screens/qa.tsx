'use client';
import { guestTabs, type QaBoard } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Field, Flex, Form, None, Oops, P, Panel, Row, Rows, Small, Stack, Submit, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

/** Live Speaker Q&A and Audience Polls during sessions. */
export default function LiveQa() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<QaBoard>(`/events/${id}/qa`, 4000);
  const [text, setText] = useState('');
  const [speakerId, setSpeakerId] = useState<string>('');
  const [pollQ, setPollQ] = useState('');
  const [pollOpts, setPollOpts] = useState('');
  const { act, error, busy } = useAct();

  const data = read.data;
  const on = ['approved', 'live'].includes(event.data?.status ?? '');
  const ask = () => {
    if (!text.trim()) return;
    act(
      () => api.post(`/events/${id}/qa/questions`, { text: text.trim(), speaker_id: speakerId ? Number(speakerId) : null }),
      () => setText(''),
    );
  };
  const addPoll = () => {
    const options = pollOpts.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!pollQ.trim() || options.length < 2) return;
    act(
      () => api.post(`/events/${id}/qa/polls`, { question: pollQ.trim(), options }),
      () => { setPollQ(''); setPollOpts(''); },
    );
  };

  return (
    <Screen title="Live Q&A and polls" event={event.data} needs={[event, read]} height={0} tabs={event.data?.my_role === 'guest' ? guestTabs(id) : undefined}>
      <Stack>
        {!on && <None>This event is over, so questions and polls are closed.</None>}
        {on && <Panel title="Ask the speaker">
          <Form submit={ask}>
            {!!data?.speakers.length && (
              <Field
                label="For which speaker? (optional)"
                value={speakerId}
                set={setSpeakerId}
                options={[['', 'Anyone on stage'], ...data.speakers.map((s): [string, string] => [String(s.id), s.name])]}
              />
            )}
            <Field label="Your question" area value={text} set={setText} required minLength={5} maxLength={280} placeholder="Keep it short so the host can read it out" />
            <Oops>{error}</Oops>
            <Acts><Submit go busy={busy}>Send question</Submit></Acts>
          </Form>
        </Panel>}

        <Panel title="Audience questions">
          {data?.questions.length ? (
            <Rows>
              {data.questions.map((q) => (
                <Row
                  key={q.id}
                  title={<Flex>{q.text} {q.status === 'live' && <Tag is="bad">On stage now</Tag>}{q.status === 'answered' && <Tag is="ok">Answered</Tag>}</Flex>}
                  detail={`${q.by}${q.speaker_name ? ` · for ${q.speaker_name}` : ''}`}
                  end={
                    <Acts>
                      <Btn small onClick={() => act(() => api.post(`/events/${id}/qa/questions/${q.id}/vote`))}>
                        ▲ {q.votes}{q.my_vote && ' ✓'}
                      </Btn>
                      {data.can_manage && q.status !== 'live' && <TextBtn onClick={() => act(() => api.post(`/events/${id}/qa/questions/${q.id}/status`, { status: 'live' }), 'Marked on stage')}>Put live</TextBtn>}
                      {data.can_manage && q.status !== 'answered' && <TextBtn onClick={() => act(() => api.post(`/events/${id}/qa/questions/${q.id}/status`, { status: 'answered' }), 'Marked answered')}>Answered</TextBtn>}
                      {(data.can_manage || q.mine) && <TextBtn onClick={() => act(() => api.del(`/events/${id}/qa/questions/${q.id}`), 'Removed')}>Remove</TextBtn>}
                    </Acts>
                  }
                />
              ))}
            </Rows>
          ) : <None>No questions yet. Be the first to ask.</None>}
        </Panel>
      </Stack>

      <Stack>
        <Panel title="Live polls">
          {data?.polls.length ? (
            <Stack>
              {data.polls.map((p) => (
                <Stack key={p.id}>
                  <Big>{p.question}</Big>
                  <Small>{p.total_votes} {p.total_votes === 1 ? 'vote' : 'votes'}{p.closed ? ' · Closed' : ' · Tap to vote'}</Small>
                  <Chips
                    list={p.options.map((o, i) => {
                      const pct = p.total_votes ? Math.round((p.counts[i] / p.total_votes) * 100) : 0;
                      return `${o} (${p.counts[i]} · ${pct}%)`;
                    })}
                    on={p.my_vote !== null ? [`${p.options[p.my_vote]} (${p.counts[p.my_vote]} · ${p.total_votes ? Math.round((p.counts[p.my_vote] / p.total_votes) * 100) : 0}%)`] : []}
                    flip={(label) => {
                      if (p.closed) return;
                      const idx = p.options.findIndex((o, i) => `${o} (${p.counts[i]} · ${p.total_votes ? Math.round((p.counts[i] / p.total_votes) * 100) : 0}%)` === label);
                      if (idx >= 0) act(() => api.post(`/events/${id}/qa/polls/${p.id}/vote`, { option_index: idx }), 'Vote counted');
                    }}
                  />
                  {data.can_manage && !p.closed && <Acts><TextBtn onClick={() => act(() => api.post(`/events/${id}/qa/polls/${p.id}/close`), 'Poll closed')}>Close poll</TextBtn></Acts>}
                </Stack>
              ))}
            </Stack>
          ) : <None>No live polls running right now.</None>}
        </Panel>

        {on && data?.can_manage && (
          <Panel title="Start a live poll">
            <Form submit={addPoll}>
              <Field label="Question" value={pollQ} set={setPollQ} required minLength={4} maxLength={160} placeholder="Which topic should we go deeper on?" />
              <Field label="Choices (one per line, 2 to 6)" area value={pollOpts} set={setPollOpts} required placeholder={"Option A\nOption B\nOption C"} />
              <P>People tap to vote and see the split straight away.</P>
              <Acts><Submit busy={busy}>Launch poll</Submit></Acts>
            </Form>
          </Panel>
        )}
      </Stack>
    </Screen>
  );
}
