'use client';
import { guestTabs, type Questions } from '@cleo/shared';
import { AskCleo } from '../parts/ask-cleo';
import { Screen } from '@/components/screen';
import { More, None, P, Panel, Row, Rows, Small, Stack, Tag } from '@/components/ui';
import { useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

export default function Ask() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Questions>(`/events/${id}/questions`, 20000);
  const q = read.data;
  return (
    <Screen title="Ask Cleo" event={event.data} needs={[event, read]} height={0} tabs={event.data?.my_role === 'guest' ? guestTabs(id) : undefined}>
      {event.data && q && <>
        <Panel><AskCleo slug={event.data.slug} id={id} name={event.data.name} /></Panel>
        <Stack>
          {q.waiting.some((x) => x.mine) && <Panel title="You asked"><Rows>{q.waiting.filter((x) => x.mine).map((x) => <Row key={x.id} title={x.text} end={<Tag is="time">Waiting</Tag>} />)}</Rows></Panel>}
          <Panel title="Already answered">{q.answered.length ? q.answered.map((x) => <More key={x.id} label={x.text}><P>{x.answer}</P></More>) : <None>Nobody has asked anything yet.</None>}
            <Small>{q.claude ? 'Cleo answers from this event\'s details. Claude, an AI model, helps with harder questions and can be wrong.' : "Cleo matches your question with this event's details and what the organisers wrote."}</Small></Panel>
        </Stack>
      </>}
    </Screen>
  );
}
