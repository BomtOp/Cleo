'use client';
import { lookFor } from '@cleo/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { mutate } from 'swr';
import { Screen, Stander } from '@/components/screen';
import { Acts, Btn, Field, Oops, Panel, Pick, Picks, TextBtn } from '@/components/ui';
import { api, useApi } from '@/lib/data';

type Demo = { user_id: number; name: string; about: string };

function SignIn() {
  const demo = useApi<Demo[]>('/auth/demo-accounts');
  const [who, setWho] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const next = useSearchParams().get('next');
  const list = demo.data ?? [];

  async function enter(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      localStorage.removeItem('cleo.event');
      await mutate(() => true, undefined, { revalidate: true }); // forget the last person's data
      router.push(next?.startsWith('/') && !next.startsWith('//') ? next : '/'); // only ever back to a page of ours
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const near = list.slice(Math.max(0, Math.min(who - 1, list.length - 3))).slice(0, 3);
  return (
    <Screen bare title="Who's coming in?" needs={[demo]} scene={near.length ? <div className="set">{near.map((p, i) => <Stander key={p.user_id} look={lookFor(p.user_id)} x={18 + i * 32} name={p.name.split(' ')[0]} wave={p === list[who]} />)}</div> : undefined}>
      {!!list.length && <Panel>
        <p className="big">These are sample accounts, so you can look round as anyone.</p>
        <Picks>{list.map((p, i) => <Pick key={p.user_id} wide on={i === who} onClick={() => setWho(i)} note={p.about}>{p.name}</Pick>)}</Picks>
        <Acts><Btn go aria-busy={busy} onClick={() => enter(() => api.post(`/auth/demo/${list[who].user_id}`))}>Go in as {list[who].name.split(' ')[0]}</Btn></Acts>
      </Panel>}
      <Panel title={fresh ? 'Make an account' : 'Use your own account'}>
        <form onSubmit={(e) => { e.preventDefault(); enter(() => (fresh ? api.post('/auth/signup', f) : api.post('/auth/login', { email: f.email, password: f.password }))); }}>
          {fresh && <Field label="Your name" value={f.name} set={(name) => setF({ ...f, name })} autoComplete="name" required maxLength={80} />}
          <Field label="College email" type="email" value={f.email} set={(email) => setF({ ...f, email })} autoComplete="email" placeholder="you@college.edu" required />
          <Field label="Password" type="password" value={f.password} set={(password) => setF({ ...f, password })} autoComplete={fresh ? 'new-password' : 'current-password'} hint={fresh ? 'At least 8 characters' : undefined} required />
          <Oops>{error}</Oops>
          <Acts><button className={`btn ${list.length ? '' : 'go'}`} aria-busy={busy}>{fresh ? 'Make my account' : 'Sign in'}</button></Acts>
        </form>
        <TextBtn onClick={() => { setFresh(!fresh); setError(''); }}>{fresh ? 'I have an account' : "I'm new here"}</TextBtn>
      </Panel>
    </Screen>
  );
}
export default function Page() {
  return <Suspense><SignIn /></Suspense>;
}
