'use client';
import { status, type Ticket, timeFull, when } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Btn, Good, Panel, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

export default function Tickets() {
  const read = useApi<Ticket[]>('/me/tickets');
  const list = read.data ?? [];
  return (
    <Screen title={list.length > 1 ? 'Your tickets' : 'Your ticket'} needs={[read]} empty={!list.length && { title: 'No tickets yet', say: 'Get a seat at an event and its QR shows up here.', action: <Btn go href="/events">See what's on</Btn> }}>
      {list.map((t) => { const [s, w] = status('other', t.status); return <Panel key={t.event.id} title={t.event.name}>
        <p className="big">{when(t.event.starts_at)}</p>
        {t.code ? <>{/* eslint-disable-next-line @next/next/no-img-element */}<img className="qr" src={`/api/me/tickets/${t.code}/qr.svg`} alt={`QR code for ticket ${t.code}`} width={260} height={260} /><p style={{ textAlign: 'center', fontWeight: 800, letterSpacing: '.04em', overflowWrap: 'anywhere' }}>{t.code}</p>{t.checked_in_at && <Good>You came in at {timeFull(t.checked_in_at)}.</Good>}</> : <Tag is={s}>{w}</Tag>}
        <Acts><Btn href={`/events/${t.event.id}`}>About the event</Btn></Acts></Panel>; })}
    </Screen>
  );
}
