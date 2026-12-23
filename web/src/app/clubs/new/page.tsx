'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Field, Oops } from '@/components/ui';
import { api, useAct, useMe } from '@/lib/data';

export default function NewClub() {
  const me = useMe();
  const [f, setF] = useState({ name: '', tagline: '' });
  const { act, error, busy } = useAct();
  const router = useRouter();
  return (
    <Screen title="Start a club" needs={[me]}>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); act((key) => api.post('/clubs', f, key), (r: { id: number }) => router.push(`/clubs/${r.id}`)); }}>
        <p className="big">You'll be its first president. You can hand it over later without losing anything.</p>
        <Field label="Name" value={f.name} set={(name) => setF({ ...f, name })} required minLength={2} maxLength={60} />
        <Field label="What's it about?" value={f.tagline} set={(tagline) => setF({ ...f, tagline })} maxLength={140} />
        <Oops>{error}</Oops><Acts><button className="btn go" aria-busy={busy}>Start it</button></Acts>
      </form>
    </Screen>
  );
}
