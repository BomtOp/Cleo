'use client';
import { type Extra, type Payment, plural, rupees, status, when } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Form, Good, More, None, Nums, Oops, P, Pair, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextLink } from '@/components/ui';
import { api, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Till = { price: number; total: number; refunded: number; waiting: number; practice: boolean; payments: Payment[] };
const num = (s: string) => Math.round(Number(s.replace(/[,₹\s]/g, '')));

/** For organisers: the price, what's on sale, and every payment. */
export default function EventPayments() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Till>(`/events/${id}/payments`, 20000);
  const extras = useApi<Extra[]>(`/events/${id}/extras`);
  const [find, setFind] = useState('');
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const t = read.data;
  const list = t?.payments.filter((p) => `${p.by} ${p.code} ${p.label}`.toLowerCase().includes(find.toLowerCase())) ?? [];
  return (
    <Screen title={t?.total ? `${rupees(t.total)} in` : 'Tickets and payments'} event={event.data} needs={[event, read, extras]}>
      {t && event.data && <>
        <Stack>
          <Panel title="Money in"><Nums items={[[rupees(t.total), 'paid'], [t.waiting, 'paying right now'], [rupees(t.refunded), 'given back']]} />{t.practice && <Good>This is practice money. No real rupee moves until your college connects a payment company.</Good>}<TextLink href={`/events/${id}/money`}>See it in the budget</TextLink></Panel>
          <Panel title="Every payment">{t.payments.length > 5 && <Field label="Find a name or receipt" value={find} set={setFind} autoComplete="off" />}
            {list.length ? <Rows>{list.map((p) => <Paid key={p.id} p={p} id={id} manage={manage} />)}</Rows> : <None>{t.payments.length ? 'Nothing matches.' : 'Nobody has paid for anything yet.'}</None>}</Panel>
        </Stack>
        <Stack>
          {manage && <Price key={t.price} id={id} price={t.price} />}
          <Panel title="Extras">{extras.data?.length ? <Rows>{extras.data.map((x) => <Row key={x.id} title={x.name} detail={`${rupees(x.price)}. ${x.left} of ${x.stock ?? x.left} left`}>{manage && <OnSale id={id} x={x} />}</Row>)}</Rows> : <None>Sell a T-shirt, a food pass or a workshop kit next to your tickets.</None>}
            {manage && <More label="Add something to sell"><NewExtra id={id} /></More>}</Panel>
          {manage && !!extras.data?.length && <HandOver id={id} />}
        </Stack>
      </>}
    </Screen>
  );
}

function Paid({ p, id, manage }: { p: Payment; id: number; manage: boolean }) {
  const [reason, setReason] = useState('');
  const { act, error, busy } = useAct();
  const [is, word] = status('other', p.status);
  return <Row title={p.by} detail={`${p.label}. ${p.method}, ${when(p.paid_at ?? p.created_at)}. ${p.code}`} end={<><Tag is={is}>{rupees(p.amount)}</Tag></>}>
    {p.status !== 'paid' ? <Small>{word}{p.problem && `: ${p.problem}`}</Small> : p.handed_over_at ? <Small>Collected {when(p.handed_over_at)}</Small>
      : manage && <More label="Give the money back"><Field label="Why? They'll see this" value={reason} set={setReason} maxLength={200} />{p.is_ticket && <Small>Their seat goes to the next person in line.</Small>}<Oops>{error}</Oops><Acts><Btn small busy={busy} disabled={reason.trim().length < 3} onClick={() => act(() => api.post(`/events/${id}/payments/${p.id}/refund`, { reason }), `${rupees(p.amount)} given back to ${p.by}`)}>{`Give back ${rupees(p.amount)}`}</Btn></Acts></More>}</Row>;
}
function Price({ id, price }: { id: number; price: number }) {
  const [v, setV] = useState(String(price));
  const { act, error, busy } = useAct();
  const n = num(v || '0');
  return <Panel title="Ticket price"><Form submit={() => { act(() => api.patch(`/events/${id}`, { price: n }), n ? `Tickets are ${rupees(n)} now` : 'Tickets are free now'); }}><Field label="In rupees" value={v} set={setV} inputMode="numeric" hint="0 makes it free. People who already have a seat keep it at the price they paid." /><Oops>{error}</Oops><Acts><Submit busy={busy} disabled={!(n >= 0) || n === price}>Save the price</Submit></Acts></Form></Panel>;
}
function OnSale({ id, x }: { id: number; x: Extra }) {
  const { act, error } = useAct();
  return <><Switch on={x.on_sale} set={(on) => act(() => api.post(`/events/${id}/extras/${x.id}/on-sale?on=${on}`), on ? 'On sale' : 'Off sale')}>On sale</Switch><Oops>{error}</Oops></>;
}
function NewExtra({ id }: { id: number }) {
  const [f, setF] = useState({ name: '', price: '', stock: '' });
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/events/${id}/extras`, { name: f.name, price: num(f.price), stock: num(f.stock) }), `${f.name} is on sale`).then((r) => r && setF({ name: '', price: '', stock: '' })); }}>
    <Field label="What is it?" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={60} placeholder="Fest T-shirt" /><Pair><Field label="Price (₹)" value={f.price} set={(price) => setF({ ...f, price })} required inputMode="numeric" /><Field label="How many?" value={f.stock} set={(stock) => setF({ ...f, stock })} required inputMode="numeric" /></Pair>
    <Oops>{error}</Oops><Acts><Submit busy={busy} disabled={!(num(f.price) > 0 && num(f.stock) > 0)}>Put it on sale</Submit></Acts></Form>;
}
/** At the stall: a receipt works once. */
function HandOver({ id }: { id: number }) {
  const [code, setCode] = useState('');
  const [said, setSaid] = useState('');
  const { act, error, busy } = useAct();
  return <Panel title="At the stall"><Form submit={() => { setSaid(''); act(() => api.post<{ name: string; label: string }>(`/events/${id}/hand-over`, { code }), (r) => { setSaid(`Give ${r.name} their ${r.label.split(',')[0]}.`); setCode(''); }); }}><P>Type the code from their receipt, then hand it over.</P><Field label="Receipt code" value={code} set={setCode} required maxLength={40} autoComplete="off" /><Oops>{error}</Oops>{!!said && <Good>{said}</Good>}<Acts><Submit busy={busy}>Check it</Submit></Acts></Form></Panel>;
}
