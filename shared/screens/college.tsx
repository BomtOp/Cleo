'use client';
import { useState } from 'react';
import { PickPhoto } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Good, None, Oops, Panel, Small } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';

type Head = { name: string; address: string; contact: string; has_logo: boolean; can_edit: boolean };
export default function College() {
  const read = useApi<Head>('/campus/letterhead');
  return <Screen title="Letterhead" needs={[read]} scene={null}>{read.data && <Edit h={read.data} />}</Screen>;
}
function Edit({ h }: { h: Head }) {
  const [f, setF] = useState({ address: h.address, contact: h.contact });
  const { act, error, busy } = useAct();
  const save = (more: object, said: string) => act(() => api.put('/campus/letterhead', { ...f, ...more }), said);
  if (!h.can_edit) return <Panel title={h.name}><None>Only the campus office can change this.</None></Panel>;
  return <>
    <Panel title={h.name}><Small>This goes at the top of every letter, report and certificate.</Small><Field label="Address" value={f.address} set={(address) => setF({ ...f, address })} maxLength={110} /><Field label="Phone, email or website" value={f.contact} set={(contact) => setF({ ...f, contact })} maxLength={110} />
      <Oops>{error}</Oops><Acts><Btn go busy={busy} onClick={() => save({}, 'Saved')}>Save</Btn></Acts></Panel>
    <Panel title="Logo">{h.has_logo ? <Good>There's a logo on every letter.</Good> : <None>No logo yet.</None>}<Acts><PickPhoto busy={busy} pick={(logo) => save({ logo }, 'The logo is on')}>{h.has_logo ? 'Change it' : 'Add a logo'}</PickPhoto>{h.has_logo && <Btn small busy={busy} onClick={() => save({ logo: '' }, 'Logo removed')}>Remove</Btn>}</Acts></Panel></>;
}
