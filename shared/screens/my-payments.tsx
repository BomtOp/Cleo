'use client';
import { type Payment, rupees, status, when } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Btn, NameLink, Panel, Row, Rows, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

export default function MyPayments() {
  const read = useApi<Payment[]>('/me/payments');
  const list = read.data ?? [];
  const now = list.filter((p) => p.status === 'pending');
  const rest = list.filter((p) => p.status !== 'pending');
  const row = (p: Payment) => { const [is, word] = status('other', p.status); return <Row key={p.id} title={<NameLink href={`/me/payments/${p.id}`}>{p.label}</NameLink>} detail={`${rupees(p.amount)}${p.method ? ` by ${p.method}` : ''}, ${when(p.refunded_at ?? p.paid_at ?? p.created_at)}`} end={<Tag is={is}>{word}</Tag>} />; };
  return (
    <Screen title="Your payments" needs={[read]} empty={!list.length && { title: 'Nothing paid yet', say: 'Tickets and extras you buy show up here, with a receipt for each.', action: <Btn go href="/events">See what's on</Btn> }}>
      {!!now.length && <Panel title="Not finished"><Rows>{now.map(row)}</Rows></Panel>}
      {!!rest.length && <Panel title="Everything so far"><Rows>{rest.map(row)}</Rows></Panel>}
    </Screen>
  );
}
