import { type Handles, HANDLE_SITES } from '@cleo/shared';
import { useState } from 'react';
import { Acts, Field, Form, Oops, Small, Submit } from '@/components/ui';
import { useAct } from '@/lib/data';

/** Take a pasted profile link or an @name and keep just the name. */
export const tidy = (v: string) => v.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop()!.replace(/^@/, '');

export function HandlesForm({ start, save, note }: { start: Handles; save: (h: Handles) => Promise<unknown>; note: string }) {
  const [h, setH] = useState<Handles>(start);
  const { act, error, busy } = useAct();
  return <Form submit={() => { const clean = Object.fromEntries(HANDLE_SITES.map(([k]) => [k, tidy(h[k] ?? '')]).filter(([, v]) => v)) as Handles; act(() => save(clean), 'Saved').then((r) => r !== undefined && setH(clean)); }}>
    {HANDLE_SITES.map(([k, name]) => <Field key={k} label={name} value={h[k] ?? ''} set={(v) => setH({ ...h, [k]: v })} placeholder="yourname" autoComplete="off" maxLength={120} />)}
    <Small>{note}</Small><Oops>{error}</Oops><Acts><Submit busy={busy}>Save</Submit></Acts></Form>;
}
