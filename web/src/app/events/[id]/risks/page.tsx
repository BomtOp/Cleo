'use client';
import type { Overview } from '@cleo/shared';
import { useState } from 'react';
import { Bunting } from '@/components/bunting';
import { Screen } from '@/components/screen';
import { Acts, Field, More, None, Oops, Panel, Row, Rows, Tag, TextBtn, TextLink, Why } from '@/components/ui';
import { api, useAct, useApi, useEvent, useLive } from '@/lib/data';
import { useId } from '@/lib/route';

type Risks = { risks: { id: number; title: string; likelihood: number; impact: number; score: number; fallback: string; status: string }[]; spotted: string[] };
const HOW = ['', 'Hardly ever', 'Not likely', 'Maybe', 'Likely', 'Almost sure'];
const BAD = ['', 'A shrug', 'Annoying', 'A real problem', 'Very bad', 'Stops the event'];

export default function RisksPage() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<Risks>(`/events/${id}/risks`);
  const over = useApi<Overview>(`/events/${id}/overview`);
  useLive(id);
  const { act, error } = useAct();
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const open = over.data?.readiness.open ?? [];
  const passed = over.data?.readiness.passed ?? [];
  const groups = [['Approval', /\/events\/\d+$/], ['Jobs', /plan$/], ['Crew', /crew$/], ['Kit', /resources$/], ['Problems', /incidents/]] as const;
  const set = (rid: number, s: string, said: string) => act(() => api.post(`/events/${id}/risks/${rid}/status?status=${s}`), said);
  return (
    <Screen title={open.length ? `${open.length} ${open.length > 1 ? 'things' : 'thing'} to sort` : 'Ready to open'} event={event.data} needs={[event, read, over]}
      scene={<Bunting poles={groups.map(([name, link]) => ({ name, is: open.some((c) => link.test(c.link) && c.weight >= 6) ? 'bad' : open.some((c) => link.test(c.link)) ? 'time' : 'ok' }))} />}>
      <Panel title="Ready check"><p className="big">{over.data?.readiness.score}% ready. {passed.length} checks pass.</p>
        {open.length ? <Rows>{open.map((c, i) => <Row key={i} title={c.text} end={<TextLink href={c.link}>Fix</TextLink>} />)}</Rows> : <None>Nothing left to sort.</None>}
        <More label={`${passed.length} that pass`}><Rows>{passed.map((c, i) => <Row key={i} title={c.text} end={<Tag is="ok">Ready</Tag>} />)}</Rows></More></Panel>
      <div className="stack">
        <Panel title="What could go wrong">
          {!!read.data?.spotted.length && <><p>Weak spots in your plan:</p><Why items={read.data.spotted.map((s) => ['bad', s])} /></>}
          {read.data?.risks.length ? <Rows>{read.data.risks.map((r) => <Row key={r.id} later={r.status === 'closed'} title={r.title} detail={`${HOW[r.likelihood]}. ${BAD[r.impact]}. ${r.fallback ? `If it happens: ${r.fallback}` : 'No fallback yet'}`} end={<Tag is={r.status === 'closed' ? 'ok' : r.status === 'happened' || r.score >= 12 ? 'bad' : 'time'}>{r.status === 'closed' ? 'Gone' : r.status === 'happened' ? 'Happened' : r.score >= 12 ? 'Watch' : 'Small'}</Tag>}>
            {manage && r.status === 'open' && <span style={{ display: 'flex', gap: 18 }}><TextBtn onClick={() => set(r.id, 'happened', 'Noted')}>It happened</TextBtn><TextBtn onClick={() => set(r.id, 'closed', 'One less worry')}>No longer a risk</TextBtn></span>}</Row>)}</Rows> : <None>No risks written down yet.</None>}
          <Oops>{error}</Oops>{manage && <More label="Add a risk"><AddRisk id={id} /></More>}</Panel>
      </div>
    </Screen>
  );
}

function AddRisk({ id }: { id: number }) {
  const [f, setF] = useState({ title: '', likelihood: '3', impact: '3', fallback: '' });
  const { act, error, busy } = useAct();
  const pick = (words: string[]) => words.slice(1).map((w, i): [number, string] => [i + 1, w]);
  return <form onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/events/${id}/risks`, { title: f.title, likelihood: Number(f.likelihood), impact: Number(f.impact), fallback: f.fallback }), 'Added').then((r) => r && setF({ ...f, title: '', fallback: '' })); }}>
    <Field label="What could go wrong?" value={f.title} set={(title) => setF({ ...f, title })} required maxLength={160} />
    <div className="pair"><Field label="How likely?" value={f.likelihood} set={(likelihood) => setF({ ...f, likelihood })} options={pick(HOW)} /><Field label="How bad?" value={f.impact} set={(impact) => setF({ ...f, impact })} options={pick(BAD)} /></div>
    <Field label="What would you do?" value={f.fallback} set={(fallback) => setF({ ...f, fallback })} maxLength={500} /><Oops>{error}</Oops><Acts><button className="btn" aria-busy={busy}>Add it</button></Acts></form>;
}
