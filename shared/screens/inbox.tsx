'use client';
import { away, type Notifications } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Big, Br, Btn, NameLink, None, Oops, Panel, Row, Rows, Tag, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useBuzz } from '@/lib/data';

export default function Inbox() {
  const read = useApi<Notifications>('/notifications');
  const { act, error, busy } = useAct();
  const buzz = useBuzz();
  const all = read.data?.items ?? [];
  const ask = all.filter((n) => n.needs_ack && !n.acked_at);
  const rest = all.filter((n) => !ask.includes(n));
  const row = (n: Notifications['items'][number]) => <Row key={n.id} title={n.link ? <NameLink href={n.link}>{n.title}</NameLink> : n.title} detail={<>{n.body && <>{n.body}<Br /></>}{away(n.created_at)}</>}
    end={n.needs_ack && !n.acked_at ? <TextBtn onClick={() => act(() => api.post(`/notifications/${n.id}/ack`))}>Got it</TextBtn> : !n.read_at ? <Tag is="time">New</Tag> : null} />;
  return (
    <Screen title={ask.length ? `${ask.length} waiting for you` : read.data?.unread ? `${read.data.unread} new` : 'All caught up'} needs={[read]} empty={!all.length && { title: 'Nothing yet', say: "Messages about your shifts, clubs and events land here. Only what's meant for you." }}>
      {!!ask.length && <Panel title="They need to know you saw this"><Rows>{ask.map((n) => row(n))}</Rows><Oops>{error}</Oops></Panel>}
      <Panel title="Everything else">{rest.length ? <Rows>{rest.map((n) => row(n))}</Rows> : <None>Nothing else.</None>}{!!read.data?.unread && <Acts><Btn busy={busy} onClick={() => act(() => api.post('/notifications/read'))}>Mark all as read</Btn></Acts>}</Panel>
      {buzz && !buzz.on && <Panel title="Busy in another tab?"><Big>Let Cleo buzz you when a shift, delay or emergency comes in. It works while Cleo is open somewhere.</Big><Acts><Btn onClick={buzz.ask}>Buzz me</Btn></Acts></Panel>}
    </Screen>
  );
}
