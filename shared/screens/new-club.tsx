'use client';
import { useState } from 'react';
import { useGo } from '@/lib/route';
import { Screen } from '@/components/screen';
import { Acts, Big, Field, Form, Oops, Submit } from '@/components/ui';
import { api, useAct, useMe } from '@/lib/data';

export default function NewClub() {
  const me = useMe();
  const [f, setF] = useState({ name: '', tagline: '', about: '', meets: '' });
  const { act, error, busy } = useAct();
  const go = useGo();
  return (
    <Screen title="Start a club" needs={[me]}>
      <Form panel submit={() => { act((key) => api.post('/clubs', f, key), (r: { id: number }) => go.push(`/clubs/${r.id}`)); }}>
        <Big>You'll be its first president. You can hand it over later without losing anything.</Big>
        <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={60} />
        <Field label="In one line" value={f.tagline} set={(tagline) => setF({ ...f, tagline })} maxLength={140} placeholder="We build things and show them off" />
        <Field label="What do you do?" area value={f.about} set={(about) => setF({ ...f, about })} maxLength={1000} />
        <Field label="When and where do you meet?" value={f.meets} set={(meets) => setF({ ...f, meets })} maxLength={140} placeholder="Tuesdays, 6 PM, Tech room" />
        <Oops>{error}</Oops><Acts><Submit go busy={busy}>Start it</Submit></Acts>
      </Form>
    </Screen>
  );
}
