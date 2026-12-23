import { plural } from '@cleo/shared';
import { Tick } from '@/components/fun';
import { Good, Panel, Row, Rows, Small } from '@/components/ui';
import { useKept } from '@/lib/data';

/** What to carry, as a bag you pack. The ticks stay on this device: nobody else needs to know what's in your bag. */
export function Bring({ id, list }: { id: number; list: string[] }) {
  const [packed, setPacked] = useKept<string[]>(`cleo.bag.${id}`, []);
  if (!list.length) return null;
  const left = list.filter((x) => !packed.includes(x)).length;
  return <Panel title="What to carry">
    <Rows>{list.map((x) => { const on = packed.includes(x); return <Row key={x} lead={<Tick on={on} label={x} flip={() => setPacked(on ? packed.filter((y) => y !== x) : [...packed, x])} />} title={x} />; })}</Rows>
    {left ? <Small>{plural(left, 'thing')} to pack.</Small> : <Good>Bag packed. Off you go.</Good>}
  </Panel>;
}
