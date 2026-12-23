'use client';
import { away, status } from '@cleo/shared';
import Link from 'next/link';
import { Screen } from '@/components/screen';
import { Btn, None, Panel, Row, Rows, Tag } from '@/components/ui';
import { useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Line = { id: number; title: string; severity: string; status: string; is_simulation: boolean; created_at: string; duplicate_of: number | null };
const CLOSED = ['resolved', 'rejected', 'withdrawn', 'duplicate'];

export default function Problems() {
  const id = useId();
  const event = useEvent(id);
  const list = useApi<Line[]>(`/events/${id}/incidents`);
  useLive(id);
  const open = list.data?.filter((i) => !CLOSED.includes(i.status)) ?? [];
  const over = list.data?.filter((i) => CLOSED.includes(i.status)) ?? [];
  const row = (i: Line) => { const [s, w] = status('incident', i.status); return <Row key={i.id} title={<Link href={`/events/${id}/incidents/${i.duplicate_of ?? i.id}`}>{i.title}</Link>} detail={`${away(i.created_at)}${i.is_simulation ? '. Practice' : ''}${i.severity === 'critical' ? '. Serious' : ''}`} end={<Tag is={s}>{w}</Tag>} />; };
  return (
    <Screen title={open.length ? `${open.length} to sort out` : 'Nothing is wrong'} event={event.data} needs={[event, list]}>
      <Panel title="Open">{open.length ? <Rows>{open.map(row)}</Rows> : <None>All clear.</None>}<div className="acts"><Btn go={!open.length} href={`/events/${id}/report`}>Report a problem</Btn></div></Panel>
      {!!over.length && <Panel title="Sorted">{<Rows>{over.map(row)}</Rows>}</Panel>}
    </Screen>
  );
}
