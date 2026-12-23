'use client';
import { away, type Complaint, guestTabs, type HelpDesk } from '@cleo/shared';
import { useState } from 'react';
import { Call } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Good, None, Oops, Pair, Panel, Pick, Picks, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const URGENT: [string, string][] = [['hurt', "Someone's hurt"], ['unsafe', "I don't feel safe"], ['lost', "Someone's lost"]];
const ABOUT: Record<string, string> = { people: 'How someone behaved', safety: 'Something unsafe', food: 'Food or water', crowd: 'Crowds or queues', clean: 'Toilets or rubbish', other: 'Something else' };
const STATE: Record<Complaint['status'], ['bad' | 'time' | 'ok', string]> = { new: ['bad', 'New'], looking: ['time', 'Being looked at'], sorted: ['ok', 'Sorted'] };

export default function Help() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<HelpDesk>(`/events/${id}/help`, 20000);
  const { act } = useAct();
  const h = read.data;
  const on = ['live', 'wrap_up'].includes(event.data?.status ?? '');
  const waiting = h?.inbox?.filter((c) => c.status !== 'sorted') ?? [];
  return (
    <Screen title={waiting.length ? `${waiting.length} in the complaint box` : 'Need a hand?'} event={event.data} needs={[event, read]} tabs={event.data?.my_role === 'guest' ? guestTabs(id) : undefined}>
      {h && <>
        <Stack>
          {h.inbox && <Panel title="Complaint box">{h.inbox.length ? <Rows>{h.inbox.map((c) => <Handle key={c.id} id={id} c={c} manage={h.can_manage} />)}</Rows> : <None>Empty. That's a good sign.</None>}<Small>Crew can't open this. Some of it may be about them.</Small></Panel>}
          {on && <Urgent id={id} go={!h.inbox} />}
          <Panel title="Numbers to call">
            <Rows>{h.lines.map((l) => <Row key={l.id} title={l.label} detail={l.campus ? 'Works any day' : 'For this event'} end={<><Call phone={l.phone} label={l.label} />{!l.campus && h.can_manage && <TextBtn onClick={() => act(() => api.del(`/events/${id}/help/lines/${l.id}`), 'Removed')}>Remove</TextBtn>}</>} />)}</Rows>
            {h.can_manage && <AddLine id={id} />}
          </Panel>
        </Stack>
        <Stack>
          <Complain id={id} />
          {!!h.mine.length && <Panel title="What you told us"><Rows>{h.mine.map((c) => <Row key={c.id} title={ABOUT[c.about]} detail={`${c.text} ${away(c.created_at)}.`} end={<Tag is={STATE[c.status][0]}>{STATE[c.status][1]}</Tag>}>{c.reply && <Good>{c.reply}</Good>}</Row>)}</Rows></Panel>}
        </Stack>
      </>}
    </Screen>
  );
}

/** Calling comes first. This is for when shouting for an organiser is faster than explaining over the phone. */
function Urgent({ id, go }: { id: number; go: boolean }) {
  const [what, setWhat] = useState('');
  const [where, setWhere] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const { act, error, busy } = useAct();
  if (sent) return <Panel title="They know"><Big>Every organiser has just been told where to go. Stay with the person if you can, and call a number below if it's serious.</Big><Acts><Btn onClick={() => { setSent(false); setWhat(''); setWhere(''); setNote(''); }}>Report something else</Btn></Acts></Panel>;
  return <Panel title="Is something wrong right now?">
    <Big>If someone's life is in danger, call 112 first.</Big>
    <Picks>{URGENT.map(([k, t]) => <Pick key={k} wide on={what === k} onClick={() => setWhat(k)}>{t}</Pick>)}</Picks>
    {what && <Form submit={() => { act((key) => api.post(`/events/${id}/help/urgent`, { what, where, note }, key), () => setSent(true)); }}>
      <Field label="Where exactly?" value={where} set={setWhere} required minLength={2} maxLength={120} placeholder="Left of the stage" />
      <Field label="Anything they should know? (optional)" value={note} set={setNote} maxLength={300} />
      <Oops>{error}</Oops><Acts><Submit go={go} busy={busy}>Tell every organiser</Submit></Acts></Form>}
  </Panel>;
}

function Complain({ id }: { id: number }) {
  const [about, setAbout] = useState('');
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const { act, error, busy } = useAct();
  return <Panel title="Something bugging you?">
    <Picks>{Object.entries(ABOUT).map(([k, t]) => <Pick key={k} on={about === k} onClick={() => setAbout(k)}>{t}</Pick>)}</Picks>
    {about && <Form submit={() => { act((key) => api.post(`/events/${id}/complaints`, { about, text, anonymous }, key), () => { setAbout(''); setText(''); toast('In the box. Thanks for telling us'); }); }}>
      <Field label="What happened?" area value={text} set={setText} required minLength={5} maxLength={1500} />
      <Switch on={anonymous} set={setAnonymous} note={anonymous ? "Your name isn't saved anywhere, so nobody can write back to you" : 'Organisers see your name and can reply'}>Leave my name out</Switch>
      <Oops>{error}</Oops><Acts><Submit busy={busy}>Put it in the box</Submit></Acts></Form>}
    <Small>Only this event's organisers and faculty read these.</Small>
  </Panel>;
}

function Handle({ id, c, manage }: { id: number; c: Complaint; manage: boolean }) {
  const [reply, setReply] = useState('');
  const { act, error, busy } = useAct();
  const set = (status: string, said: string) => act(() => api.post(`/events/${id}/complaints/${c.id}`, { status, reply }), said);
  return <Row title={ABOUT[c.about]} detail={`${c.by ?? 'No name'}, ${away(c.created_at)}`} end={<Tag is={STATE[c.status][0]}>{STATE[c.status][1]}</Tag>} later={c.status === 'sorted'}>
    <Big>{c.text}</Big>{c.reply && <Good>{c.reply}</Good>}
    {manage && c.status !== 'sorted' && <><Field label={c.by ? 'What did you do about it? They get this' : 'What did you do about it?'} value={reply} set={setReply} maxLength={500} /><Oops>{error}</Oops>
      <Acts>{c.status === 'new' && <Btn small busy={busy} onClick={() => set('looking', c.by ? 'They know you saw it' : 'Marked')}>On it</Btn>}<Btn busy={busy} disabled={!reply.trim()} onClick={() => set('sorted', 'Sorted')}>It's sorted</Btn></Acts></>}
  </Row>;
}

function AddLine({ id }: { id: number }) {
  const [label, setLabel] = useState('');
  const [phone, setPhone] = useState('');
  const { act, error, busy } = useAct();
  return <Form submit={() => { act(() => api.post(`/events/${id}/help/lines`, { label, phone }), () => { setLabel(''); setPhone(''); }); }}>
    <Pair><Field label="Who is it?" value={label} set={setLabel} required minLength={2} maxLength={60} /><Field label="Number" value={phone} set={setPhone} required maxLength={18} inputMode="numeric" /></Pair>
    <Oops>{error}</Oops><Acts><Submit busy={busy}>Add a number</Submit></Acts></Form>;
}
