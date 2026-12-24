'use client';
import { away, plural, rupees, status } from '@cleo/shared';
import { useState } from 'react';
import { num } from '../parts/num';
import { PickFile } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Form, Good, H2, More, None, Nums, Oops, Pair, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn, Time } from '@/components/ui';
import { api, download, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Bill = { id: number; what: string; amount: number; pay_back: boolean; status: string; reason: string; by: string; mine: boolean; team_id: number | null; line_id: number | null; decided_by: string | null; decided_at: string | null; paid_at: string | null; paid_note: string; created_at: string; files: { id: number; name: string }[] };
type Bills = { can_manage: boolean; whole: boolean; teams: { id: number; name: string }[]; lines: { id: number; label: string; planned: number; actual: number; team_id: number | null }[];
  shares: { id: number; name: string; planned: number; spent: number }[]; totals: { waiting: number; approved: number; to_pay: number }; bills: Bill[] };

/** Bills from the crew: sent with a receipt, answered by whoever looks after money, paid back and written down. */
export default function Expenses() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Bills>(`/events/${id}/expenses`, 20000);
  useLive(id);
  const [f, setF] = useState({ show: '', team: '', find: '' });
  const d = read.data;
  const waiting = d?.bills.filter((b) => b.status === 'waiting') ?? [];
  const list = d?.bills.filter((b) => (!f.show || (f.show === 'pay' ? b.status === 'approved' && b.pay_back : b.status === f.show)) && (!f.team || b.team_id === Number(f.team)) && `${b.what} ${b.by}`.toLowerCase().includes(f.find.trim().toLowerCase())) ?? [];
  const turn = d?.can_manage ? waiting[0]?.id : undefined;
  return <Screen title={d?.can_manage && waiting.length ? `${plural(waiting.length, 'bill')} to answer` : 'Bills'} event={event.data} needs={[event, read]}>{d && <>
    <Panel title={d.whole ? 'All bills' : d.shares.length ? "Your department's bills" : 'Your bills'}>
      <Nums items={[[rupees(d.totals.waiting), 'waiting'], [rupees(d.totals.approved), 'approved'], [rupees(d.totals.to_pay), 'to pay back']]} />
      {d.bills.length > 3 && <><Pair><Field label="Show" value={f.show} set={(show) => setF({ ...f, show })} options={[['', 'All'], ['waiting', 'Waiting'], ['approved', 'Approved'], ['pay', 'To pay back'], ['paid', 'Paid back'], ['rejected', 'Turned down']]} /><Field label="Department" value={f.team} set={(team) => setF({ ...f, team })} options={[['', 'All'], ...d.teams.map((t): [number, string] => [t.id, t.name])]} /></Pair>
        <Field label="Find" value={f.find} set={(find) => setF({ ...f, find })} placeholder="What, or who" /></>}
      {list.length ? <Rows>{list.map((b) => <One key={b.id} b={b} d={d} go={b.id === turn} />)}</Rows> : <None>{d.bills.length ? 'None like that.' : 'No bills yet.'}</None>}
    </Panel>
    <Stack>
      {event.data?.my_role !== 'faculty' && !['closed', 'cancelled'].includes(event.data?.status ?? '') && <Send id={id} d={d} go={!turn} />}
      {!!d.shares.length && <Panel title="Each department's share"><Rows>{d.shares.map((s) => <Row key={s.id} title={s.name} detail={`${rupees(s.spent)} of ${rupees(s.planned)}`} end={<Tag is={s.spent > s.planned ? 'bad' : 'ok'}>{s.spent > s.planned ? `${rupees(s.spent - s.planned)} over` : `${rupees(s.planned - s.spent)} left`}</Tag>} />)}</Rows></Panel>}
    </Stack></>}</Screen>;
}

function One({ b, d, go }: { b: Bill; d: Bills; go: boolean }) {
  const { act, error, busy } = useAct();
  const guess = d.lines.filter((l) => l.team_id && l.team_id === b.team_id);
  const [line, setLine] = useState(String(guess.length === 1 ? guess[0].id : ''));
  const [text, setText] = useState('');
  const [is, word] = b.status === 'approved' ? (['ok', b.pay_back ? 'To pay back' : 'Approved'] as const) : b.status === 'paid' ? (['ok', 'Paid back'] as const) : b.status === 'rejected' ? (['bad', 'Turned down'] as const) : status('other', b.status);
  const team = d.teams.find((t) => t.id === b.team_id)?.name;
  return <Row title={b.what} detail={`${b.mine ? 'You' : b.by}${team ? `, ${team}` : ''}, ${away(b.created_at)}${b.pay_back ? '' : '. Paid by the club'}`} end={<><Time>{rupees(b.amount)}</Time><Tag is={is}>{word}</Tag></>}>
    {!!b.reason && <Small>{`${b.decided_by}: ${b.reason}`}</Small>}{!!b.paid_note && <Small>{`Paid: ${b.paid_note}`}</Small>}
    {b.files.map((x) => <TextBtn key={x.id} onClick={() => act(() => download('document', x.id))}>See the receipt</TextBtn>)}
    {!b.files.length && b.status === 'waiting' && <Small>No receipt came with it.</Small>}
    {d.can_manage && b.status === 'waiting' && !b.mine && <>
      <Field label="Which budget line?" value={line} set={setLine} options={[['', 'Choose one'], ...d.lines.map((l): [number, string] => [l.id, `${l.label}, ${rupees(l.planned - l.actual)} left`])]} />
      <Acts><Btn go={go} busy={busy} disabled={!line} onClick={() => act(() => api.post(`/expenses/${b.id}/decide`, { yes: true, line_id: Number(line) }), 'Approved, and counted in the budget')}>Approve</Btn></Acts>
      <More label="Turn it down"><Field label="Why?" value={text} set={setText} maxLength={300} /><Acts><Btn small busy={busy} disabled={text.trim().length < 3} onClick={() => act(() => api.post(`/expenses/${b.id}/decide`, { yes: false, reason: text }), 'Turned down. They can see why')}>Turn it down</Btn></Acts></More></>}
    {d.can_manage && b.status === 'waiting' && b.mine && <Small>Somebody else has to answer your own bill.</Small>}
    {d.can_manage && b.status === 'approved' && b.pay_back && !b.mine && <More label="I've paid them"><Field label="How? (UPI, cash, reference)" value={text} set={setText} maxLength={120} /><Small>Cleo only writes it down. Send the money yourself first.</Small><Acts><Btn small busy={busy} onClick={() => act(() => api.post(`/expenses/${b.id}/paid`, { note: text }), 'Marked as paid')}>Mark it paid</Btn></Acts></More>}
    {b.mine && b.status === 'waiting' && <TextBtn onClick={() => act(() => api.del(`/expenses/${b.id}`), 'Taken back')}>Take it back</TextBtn>}
    <Oops>{error}</Oops></Row>;
}

function Send({ id, d, go }: { id: number; d: Bills; go: boolean }) {
  const blank = { what: '', amount: '', team: '', pay_back: true, receipt: '', name: '' };
  const [f, setF] = useState(blank);
  const [bad, setBad] = useState('');
  const { act, error, busy } = useAct();
  return <Form panel submit={() => { const amount = num(f.amount); if (!(amount > 0)) return setBad('Write the amount as a number, like 450.'); setBad('');
    act((key) => api.post(`/events/${id}/expenses`, { what: f.what, amount, team_id: Number(f.team) || null, pay_back: f.pay_back, receipt: f.receipt, receipt_name: f.name }, key), 'Sent. You get a message when it is answered').then((r) => r && setF({ ...blank, team: f.team })); }}>
    <H2>Send a bill</H2><Field label="What did you buy?" value={f.what} set={(what) => setF({ ...f, what })} required minLength={2} maxLength={120} placeholder="Water cans, 20" />
    <Pair><Field label="How much? (₹)" value={f.amount} set={(amount) => setF({ ...f, amount })} inputMode="numeric" required /><Field label="For which department?" value={f.team} set={(team) => setF({ ...f, team })} options={[['', 'The whole event'], ...d.teams.map((t): [number, string] => [t.id, t.name])]} /></Pair>
    <Switch on={f.pay_back} set={(pay_back) => setF({ ...f, pay_back })}>I paid, so pay me back</Switch>
    {f.receipt ? <><Good>{f.name || 'Receipt added'}</Good><TextBtn onClick={() => setF({ ...f, receipt: '', name: '' })}>Take it off</TextBtn></> : <Acts><PickFile pick={(receipt, name) => setF({ ...f, receipt, name })}>Add the receipt</PickFile></Acts>}
    <Small>A photo or a PDF.</Small><Oops>{bad || error}</Oops><Acts><Submit go={go} busy={busy}>Send it</Submit></Acts></Form>;
}
