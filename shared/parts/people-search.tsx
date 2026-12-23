'use client';
import { useDeferredValue, useState } from 'react';
import { useApi } from '@/lib/data';
import { Face, Field, Group, None, Row, Rows, TextBtn } from '@/components/ui';

/** Find someone on campus by name. Emails are never shown. */
export function PeopleSearch({ label, pick, action }: { label: string; pick: (p: { id: number; name: string }) => void; action: string }) {
  const [q, setQ] = useState('');
  const late = useDeferredValue(q.trim());
  const { data } = useApi<{ id: number; name: string }[]>(late.length > 1 ? `/users/search?q=${encodeURIComponent(late)}` : null);
  return <Group><Field label={label} value={q} set={setQ} placeholder="Start typing a name" autoComplete="off" />
    {late.length > 1 && data && (data.length ? <Rows>{data.map((p) => <Row key={p.id} lead={<Face id={p.id} />} title={p.name} end={<TextBtn onClick={() => { pick(p); setQ(''); }}>{action}</TextBtn>} />)}</Rows> : <None>Nobody by that name.</None>)}</Group>;
}
