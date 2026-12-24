'use client';
import { type Handles, type Profile, when } from '@cleo/shared';
import { useState } from 'react';
import { MyDetails } from '../parts/my-details';
import { HandlesForm } from '../parts/handles';
import { Screen, Settings } from '@/components/screen';
import { Acts, Btn, Chips, Field, fromLocal, H2, None, Oops, Pair, Panel, Row, Rows, Small, Stack, Switch, TextBtn, toLocal } from '@/components/ui';
import { api, useAct, useApi } from '@/lib/data';

const TOPICS = ['Hackathons', 'Workshops', 'Music', 'Sports', 'Design', 'Photography', 'Drama', 'Robotics', 'Social work'];
const TEAMS = ['Stage', 'Sound', 'Registration', 'Hospitality', 'Logistics', 'Media', 'Security'];

export default function ProfilePage() {
  const read = useApi<Profile>('/me/profile');
  const skills = useApi<{ id: number; name: string; needs_verification: boolean }[]>('/skills');
  const handles = useApi<Handles>('/me/handles');
  return <Screen title="What you bring" needs={[read, skills, handles]}>{read.data && skills.data && handles.data && <><Editor p={read.data} skills={skills.data} /><MyDetails /><Panel title="Your social pages"><HandlesForm start={handles.data} save={(h) => api.put('/me/handles', { handles: h })} note="Just the name, never a password. Your squad sees them, and those sites come first when you share. Cleo can't post for you." /></Panel><Settings /></>}</Screen>;
}

function Editor({ p, skills }: { p: Profile; skills: { id: number; name: string; needs_verification: boolean }[] }) {
  const [f, setF] = useState({ bio: p.bio, interests: p.interests, opted_out: p.opted_out, shared_pool: p.shared_pool, max_hours: String(p.max_hours), skill_ids: p.skills.map((s) => s.id), availability: p.availability });
  const tomorrow = new Date(Date.now() + 864e5);
  const at = (h: number) => toLocal(new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), h));
  const [slot, setSlot] = useState({ from: at(9), to: at(17) });
  const { act, error, busy } = useAct();
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const ok = slot.from < slot.to;
  const teams = [...new Set([...TEAMS, ...f.opted_out])];
  const topics = [...new Set([...TOPICS, ...f.interests])];
  return <>
    <Stack>
      <Panel title="When you're free">{f.availability.length ? <Rows>{f.availability.map((a, i) => <Row key={i} title={when(a.starts_at)} detail={`Until ${when(a.ends_at)}`} end={<TextBtn onClick={() => setF({ ...f, availability: f.availability.filter((_, k) => k !== i) })}>Remove</TextBtn>} />)}</Rows> : <None>No free time yet, so nobody can ask you.</None>}
        <Pair><Field label="From" type="datetime-local" value={slot.from} set={(from) => setSlot({ ...slot, from })} /><Field label="To" type="datetime-local" value={slot.to} set={(to) => setSlot({ ...slot, to })} error={ok ? undefined : 'This has to be after the start'} /></Pair>
        <Acts><Btn disabled={!ok} onClick={() => setF({ ...f, availability: [...f.availability, { starts_at: fromLocal(slot.from), ends_at: fromLocal(slot.to) }].sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at)) })}>Add this time</Btn></Acts>
        <Field label="Most hours in a day" type="number" min={1} max={24} value={f.max_hours} set={(max_hours) => setF({ ...f, max_hours })} /></Panel>
      <Panel title="Who can ask you"><Switch on={f.shared_pool} set={(shared_pool) => setF({ ...f, shared_pool })} note="Off means only your own clubs, and clubs they work with">Any club on campus</Switch></Panel>
    </Stack>
    <Stack>
      <Panel title="What you can do">{skills.map((s) => { const mine = p.skills.find((x) => x.id === s.id); const on = f.skill_ids.includes(s.id); return <Switch key={s.id} on={on} set={() => setF({ ...f, skill_ids: flip(f.skill_ids, s.id) })} note={on && mine?.verified ? 'Checked by a club lead' : s.needs_verification && on ? 'A club lead has to check this before it counts' : undefined}>{s.name}</Switch>; })}</Panel>
      <Panel title="What you like"><Chips list={topics} on={f.interests} flip={(t) => setF({ ...f, interests: flip(f.interests, t) })} /><H2>Rather not</H2><Chips list={teams} on={f.opted_out} flip={(t) => setF({ ...f, opted_out: flip(f.opted_out, t) })} /><Small>Nobody will suggest you for these teams.</Small><Field label="A line about you" area value={f.bio} set={(bio) => setF({ ...f, bio })} maxLength={500} />
        <Oops>{error}</Oops><Acts><Btn go busy={busy} disabled={!(Number(f.max_hours) >= 1 && Number(f.max_hours) <= 24)} onClick={() => act(() => api.put('/me/profile', { ...f, max_hours: Number(f.max_hours) }), 'Saved')}>Save everything</Btn></Acts></Panel>
    </Stack></>;
}
