import { type Extra, plural, rupees } from '@cleo/shared';
import { Btn, None, Oops, Panel, Row, Rows } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';
import { useGo } from '@/lib/route';

/** Things to buy besides a ticket, such as a T-shirt or a food pass. */
export function Shop({ id, quiet }: { id: number; quiet?: boolean }) {
  const read = useApi<Extra[]>(`/events/${id}/extras`);
  const go = useGo();
  const { act, error, busy } = useAct();
  const list = read.data?.filter((x) => x.on_sale) ?? [];
  if (!list.length) return quiet ? null : <None>Nothing on sale.</None>;
  return <Panel title="Get something extra"><Rows>{list.map((x) => <Row key={x.id} title={x.name} detail={x.left ? `${rupees(x.price)}, ${plural(x.left, 'left', 'left')}` : 'Sold out'}
    end={x.left > 0 && <Btn small busy={busy} onClick={() => act((key) => api.post<{ payment_id: number }>(`/events/${id}/extras/${x.id}/buy`, undefined, key), (r) => go.push(`/me/payments/${r.payment_id}`))}>Buy</Btn>} />)}</Rows><Oops>{error}</Oops></Panel>;
}
