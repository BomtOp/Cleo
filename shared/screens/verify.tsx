'use client';
import { date, plural } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Big, P, Panel, Small, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';
import { useParam } from '@/lib/route';

type Cert = { name: string; event: string; club: string; institution: string; kind: string; detail: string; hours: number; event_on: string; issued_at: string; code: string; valid: boolean };

/** Where a certificate's code leads, for whoever was handed one. */
export default function Verify() {
  const read = useApi<Cert>(`/verify/${encodeURIComponent(useParam('code'))}`);
  const c = read.data;
  return <Screen bare height={0} title={c ? (c.valid ? "It's real" : 'This one was cancelled') : ''} needs={[read]}>{c && <Panel title={c.name}><Tag is={c.valid ? 'ok' : 'bad'}>{c.valid ? 'Still counts' : 'No longer counts'}</Tag>
    <Big>{[c.kind, c.detail].filter(Boolean).join(', ')}</Big><P>{`${c.event}, ${date(c.event_on)} ${new Date(c.event_on).getFullYear()}. By ${c.club}, ${c.institution}.`}</P>{!!c.hours && <P>{`${plural(c.hours, 'hour')} given.`}</P>}<Small>{`${c.code}, issued ${date(c.issued_at)} ${new Date(c.issued_at).getFullYear()}`}</Small></Panel>}</Screen>;
}
