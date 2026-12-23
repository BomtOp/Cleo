'use client';
import { type Payment, rupees, when } from '@cleo/shared';
import { useEffect, useState } from 'react';
import { useClock } from '../parts/clock';
import { Screen } from '@/components/screen';
import { Acts, B, Big, Btn, Good, None, Oops, P, Panel, Pick, Picks, Row, Rows, Small, Stack, Switch, Tag, TextBtn } from '@/components/ui';
import { api, refresh, toast, useAct, useApi } from '@/lib/data';
import { useGo, useId } from '@/lib/route';

const WAYS: [string, string, string][] = [['upi', 'UPI', 'GPay, PhonePe, Paytm and the rest'], ['card', 'Card', 'Debit or credit'], ['netbanking', 'Net banking', 'Straight from your bank'], ['wallet', 'Wallet', 'Money you already loaded']];

/** One payment: choose how to pay, then a receipt that stays. */
export default function PaymentPage() {
  const id = useId();
  const read = useApi<Payment>(`/me/payments/${id}`);
  const p = read.data;
  return (
    <Screen title={!p ? '' : p.status === 'paid' ? "It's paid" : p.status === 'refunded' ? 'Money given back' : p.status === 'expired' ? 'Time ran out' : `Pay ${rupees(p.amount)}`} needs={[read]} height={0}>
      {p && (p.status === 'pending' ? <Checkout p={p} /> : p.status === 'expired' ? <Panel title={p.label}><Big>{p.is_ticket ? 'The seat went back for someone else. You can try again if there are any left.' : 'It went back on the shelf. You can try again if there are any left.'}</Big><P>You weren't charged.</P><Acts><Btn go href={`/events/${p.event.id}`}>Back to the event</Btn></Acts></Panel> : <Receipt p={p} />)}
    </Screen>
  );
}

function Checkout({ p }: { p: Payment }) {
  const [method, setMethod] = useState('upi');
  const [decline, setDecline] = useState(false);
  const { act, error, busy } = useAct();
  const go = useGo();
  const left = useClock(p.holds_until);
  useEffect(() => { if (!left) refresh(); }, [!left]);
  return <>
    <Panel title={p.label}>
      <Big>{left ? `${p.is_ticket ? 'Your seat is' : "It's"} yours for ${left}` : 'Time is nearly up'}</Big>
      <P>{when(p.event.starts_at)}</P>
      <Picks>{WAYS.map(([k, t, note]) => <Pick key={k} wide on={method === k} onClick={() => setMethod(k)} note={note}>{t}</Pick>)}</Picks>
      <Oops>{error || p.problem}</Oops>
      <Acts><Btn go busy={busy} disabled={!left} onClick={() => act(() => api.post(`/me/payments/${p.id}/pay`, { method, decline }), 'Paid. Your receipt is ready').then((r) => { if (r === undefined) { setDecline(false); refresh(); } })}>{`Pay ${rupees(p.amount)}`}</Btn></Acts>
      <TextBtn onClick={() => act(() => api.post(`/me/payments/${p.id}/drop`), () => { toast('Cancelled. Nothing was charged'); go.replace(`/events/${p.event.id}`); })}>Cancel and let it go</TextBtn>
    </Panel>
    {p.practice && <Panel title="This is practice money"><P>No real money moves, so Cleo never asks for a card number or a UPI PIN. Everything else works as it would for real: the seat hold, the receipt and the refund.</P><Switch on={decline} set={setDecline} note="See what happens when the bank says no">Make this one fail</Switch></Panel>}
  </>;
}

function Receipt({ p }: { p: Payment }) {
  const back = p.status === 'refunded';
  return <>
    <Panel title="Receipt">
      {back ? <Tag is="time">Given back</Tag> : <Good>Paid. Keep this, or find it any time under My payments.</Good>}
      <Rows>
        <Row title={p.label} detail={when(p.event.starts_at)} end={<B>{rupees(p.amount)}</B>} /><Row title="Paid by" end={p.name} /><Row title="How" end={p.method} />
        {!!p.paid_at && <Row title="When" end={when(p.paid_at)} />}{back && <Row title="Given back" detail={p.problem} end={when(p.refunded_at!)} />}<Row title="Receipt" end={<B>{p.code}</B>} />
      </Rows>
      {p.practice && <Small>Practice payment. No real money moved.</Small>}
    </Panel>
    <Stack><Panel title={back ? 'What now?' : p.is_ticket ? "You're in" : 'Pick it up'}>
      {back ? <None>The seat or item went back for someone else.</None> : p.is_ticket ? <Big>Your ticket has a QR code for the door.</Big> : p.handed_over_at ? <Good>You picked it up {when(p.handed_over_at)}.</Good> : <Big>{`Show the code ${p.code} at the stall. It works once.`}</Big>}
      <Acts>{p.is_ticket && !back ? <Btn go href="/me/tickets">Show my ticket</Btn> : <Btn href={`/events/${p.event.id}`}>About the event</Btn>}</Acts></Panel></Stack>
  </>;
}
