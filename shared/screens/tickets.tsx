'use client';
import { rupees, status, type Ticket, timeFull, when } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Good, Panel, Qr, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

export default function Tickets() {
  const read = useApi<Ticket[]>('/me/tickets');
  const list = read.data ?? [];
  return (
    <Screen title={list.length > 1 ? 'Your tickets' : 'Your ticket'} needs={[read]} empty={!list.length && { title: 'No tickets yet', say: 'Get a seat at an event and its QR shows up here.', action: <Btn go href="/events">See what's on</Btn> }}>
      {list.map((t) => { const [s, w] = status('other', t.status); return <Panel key={t.event.id} title={t.event.name}>
        <Big>{when(t.event.starts_at)}</Big>
        {t.code ? <><Qr code={t.code} />{t.checked_in_at && <Good>You came in at {timeFull(t.checked_in_at)}.</Good>}</> : <Tag is={s}>{w}</Tag>}
        <Acts>{t.payment && (t.status === 'held' ? <Btn go href={`/me/payments/${t.payment.id}`}>{`Pay ${rupees(t.payment.amount)}`}</Btn> : <Btn href={`/me/payments/${t.payment.id}`}>Receipt</Btn>)}<Btn href={`/events/${t.event.id}`}>About the event</Btn></Acts></Panel>; })}
    </Screen>
  );
}
