'use client';
import { lookFor } from '@cleo/shared';
import { type ReactNode, useState } from 'react';
import { useGo, useQuery } from '@/lib/route';
import { Screen, Stander, Set } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Oops, Panel, Pick, Picks, Submit, TextBtn } from '@/components/ui';
import { signIn, useApi } from '@/lib/data';

type Demo = { user_id: number; name: string; about: string };

/** `extra` lets the phone app ask which server to talk to. */
export default function SignIn({ extra }: { extra?: ReactNode }) {
  const demo = useApi<Demo[]>('/auth/demo-accounts');
  const [who, setWho] = useState(0);
  const [fresh, setFresh] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = useGo();
  const next = useQuery('next');
  const list = demo.data ?? [];

  async function enter(path: string, body?: unknown) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await signIn(path, body);
      go.replace(next?.startsWith('/') && !next.startsWith('//') ? next : '/'); // only ever back to a page of ours
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const near = list.slice(Math.max(0, Math.min(who - 1, list.length - 3))).slice(0, 3);
  return (
    <Screen bare title="Who's coming in?" needs={[demo]} scene={near.length ? <Set>{near.map((p, i) => <Stander key={p.user_id} look={lookFor(p.user_id)} x={18 + i * 32} name={p.name.split(' ')[0]} wave={p === list[who]} />)}</Set> : undefined}>
      {!!list.length && <Panel>
        <Big>These are sample accounts, so you can look round as anyone.</Big>
        <Picks>{list.map((p, i) => <Pick key={p.user_id} wide on={i === who} onClick={() => setWho(i)} note={p.about}>{p.name}</Pick>)}</Picks>
        <Acts><Btn go busy={busy} onClick={() => enter(`/auth/demo/${list[who].user_id}`)}>Go in as {list[who].name.split(' ')[0]}</Btn></Acts>
      </Panel>}
      <Panel title={fresh ? 'Make an account' : 'Use your own account'}>
        <Form submit={() => { enter(fresh ? '/auth/signup' : '/auth/login', fresh ? f : { email: f.email, password: f.password }); }}>
          {fresh && <Field label="Your name" value={f.name} set={(name) => setF({ ...f, name })} autoComplete="name" required maxLength={80} />}
          <Field label="College email" type="email" value={f.email} set={(email) => setF({ ...f, email })} autoComplete="email" placeholder="you@college.edu" required />
          <Field label="Password" type="password" value={f.password} set={(password) => setF({ ...f, password })} autoComplete={fresh ? 'new-password' : 'current-password'} hint={fresh ? 'At least 8 characters' : undefined} required />
          <Oops>{error}</Oops>
          <Acts><Submit go={!list.length} busy={busy}>{fresh ? 'Make my account' : 'Sign in'}</Submit></Acts>
        </Form>
        <TextBtn onClick={() => { setFresh(!fresh); setError(''); }}>{fresh ? 'I have an account' : "I'm new here"}</TextBtn>
      </Panel>
      {extra}
    </Screen>
  );
}
