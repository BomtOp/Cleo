'use client';
import { type Profile, when } from '@cleo/shared';
import { useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Field, fromLocal, None, Oops, Panel, Row, Rows, Switch, Tag, TextBtn, toLocal } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';

const TOPICS = ['Hackathons', 'Workshops', 'Music', 'Sports', 'Design', 'Photography', 'Drama', 'Robotics', 'Social work'];
const TEAMS = ['Stage', 'Sound', 'Registration', 'Hospitality', 'Logistics', 'Media', 'Security'];

export default function ProfilePage() {
  const read = useApi<Profile>('/me/profile');
  const skills = useApi<{ id: number; name: string; needs_verification: boolean }[]>('/skills');
  return <Screen title="What you bring" needs={[read, skills]}>{read.data && skills.data && <Form p={read.data} skills={skills.data} />}</Screen>;
}

function Form({ p, skills }: { p: Profile; skills: { id: number; name: string; needs_verification: boolean }[] }) {
  const [f, setF] = useState({ bio: p.bio, interests: p.interests, opted_out: p.opted_out, shared_pool: p.shared_pool, max_hours: String(p.max_hours), skill_ids: p.skills.map((s) => s.id), availability: p.availability });
  const tomorrow = new Date(Date.now() + 864e5);
  const at = (h: number) => toLocal(new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), h));
  const [slot, setSlot] = useState({ from: at(9), to: at(17) });
  const { act, error, busy } = useAct();
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const ok = slot.from < slot.to;
  const teams = [...new Set([...TEAMS, ...f.opted_out])];
  const topics = [...new Set([...TOPICS, ...f.interests])];
  const chips = (list: string[], on: string[], set: (v: string[]) => void) => <div className="chips">{list.map((t) => <button key={t} type="button" className="pick" aria-pressed={on.includes(t)} onClick={() => set(flip(on, t))}>{t}</button>)}</div>;
  return <>
    <div className="stack">
      <Panel title="When you're free">{f.availability.length ? <Rows>{f.availability.map((a, i) => <Row key={i} title={when(a.starts_at)} detail={`Until ${when(a.ends_at)}`} end={<TextBtn onClick={() => setF({ ...f, availability: f.availability.filter((_, k) => k !== i) })}>Remove</TextBtn>} />)}</Rows> : <None>No free time yet, so nobody can ask you.</None>}
        <div className="pair"><Field label="From" type="datetime-local" value={slot.from} set={(from) => setSlot({ ...slot, from })} /><Field label="To" type="datetime-local" value={slot.to} set={(to) => setSlot({ ...slot, to })} error={ok ? undefined : 'This has to be after the start'} /></div>
        <Acts><button type="button" className="btn" disabled={!ok} onClick={() => setF({ ...f, availability: [...f.availability, { starts_at: fromLocal(slot.from), ends_at: fromLocal(slot.to) }].sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at)) })}>Add this time</button></Acts>
        <Field label="Most hours in a day" type="number" min={1} max={24} value={f.max_hours} set={(max_hours) => setF({ ...f, max_hours })} /></Panel>
      <Panel title="Who can ask you"><Switch on={f.shared_pool} set={(shared_pool) => setF({ ...f, shared_pool })} note="Off means only your own clubs, and clubs they work with">Any club on campus</Switch></Panel>
    </div>
    <div className="stack">
      <Panel title="What you can do"><Rows>{skills.map((s) => { const mine = p.skills.find((x) => x.id === s.id); const on = f.skill_ids.includes(s.id); return <Row key={s.id} title={<label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={on} onChange={() => setF({ ...f, skill_ids: flip(f.skill_ids, s.id) })} />{s.name}</label>} detail={s.needs_verification && on && !mine?.verified ? 'A club lead has to check this before it counts' : undefined} end={mine?.verified && on ? <Tag is="ok">Checked</Tag> : null} />; })}</Rows></Panel>
      <Panel title="What you like">{chips(topics, f.interests, (interests) => setF({ ...f, interests }))}<h2 style={{ marginTop: 18 }}>Rather not</h2>{chips(teams, f.opted_out, (opted_out) => setF({ ...f, opted_out }))}<small>Nobody will suggest you for these teams.</small><Field label="A line about you" area value={f.bio} set={(bio) => setF({ ...f, bio })} maxLength={500} />
        <Oops>{error}</Oops><Acts><button type="button" className="btn go" aria-busy={busy} disabled={!(Number(f.max_hours) >= 1 && Number(f.max_hours) <= 24)} onClick={() => act(() => api.put('/me/profile', { ...f, max_hours: Number(f.max_hours) }), 'Saved')}>Save everything</button></Acts></Panel>
    </div></>;
}
