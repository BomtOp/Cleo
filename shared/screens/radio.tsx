'use client';
import { away, type RadioState } from '@cleo/shared';
import { useState } from 'react';
import { useCall, useMic, useTalk } from '../parts/voice';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Face, Field, Flex, Form, None, Oops, P, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextBtn, TextLink } from '@/components/ui';
import { api, playClip, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const CODES = ['Copy that', 'On my way', 'Need backup', 'Standby', 'All clear', 'Check mic'];

/** The crew's walkie-talkie: voice clips, quick codes, and a call with everyone on the channel. */
export default function Radio() {
  const id = useId();
  const event = useEvent(id);
  const [channel, setChannel] = useState('all');
  const read = useApi<RadioState>(`/events/${id}/radio?channel=${encodeURIComponent(channel)}`, 4000);
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [playing, setPlaying] = useState<number | null>(null);
  const { act, error, busy } = useAct();
  const d = read.data;
  const mic = useMic();
  const call = useCall(id, channel, d?.me.id);
  const send = (body: object) => api.post(`/events/${id}/radio/transmit`, { channel, priority: urgent, ...body });
  const talk = useTalk((clip) => send({ kind: 'voice', ...clip }));
  const play = async (clip: number) => { setPlaying(clip); try { await playClip(id, clip); } catch { toast("Couldn't play that clip"); } setPlaying(null); };
  const here = d?.channels.find((c) => c.id === channel)?.label ?? '';
  const others = (d?.in_call_count ?? 0) - (d?.online.some((p) => p.me && p.in_call) ? 1 : 0);

  return (
    <Screen title="Radio" event={event.data} needs={[event, read]}>
      {d && <>
        <Stack>
          <Panel title="Channel">
            <Chips list={d.channels.map((c) => c.label)} on={[here]} flip={(label) => { const to = d.channels.find((c) => c.label === label)?.id; if (to && talk.ms === null) setChannel(to); }} />
            <Small>{`${d.online.length} listening, ${d.in_call_count} on a call`}</Small>
          </Panel>
          <Panel title="Talk">
            {mic.record ? <>
              <Big>{talk.ms === null ? `Everyone on ${here} can play it back.` : `Recording, ${(talk.ms / 1000).toFixed(0)} of 30 seconds`}</Big>
              <Oops>{talk.error}</Oops>
              <Acts>{talk.ms === null ? <Btn go busy={talk.busy} onClick={talk.start}>Tap to talk</Btn> : <Btn go onClick={talk.stop}>Stop and send</Btn>}</Acts>
            </> : <P>Voice needs the website in a browser with a microphone. Codes and notes work here.</P>}
            <Small>Quick codes</Small>
            <Chips list={CODES} on={[]} flip={(code) => { act(() => send({ kind: 'code', text: code }), `Sent “${code}”`); }} />
            <Form submit={() => { if (text.trim()) act(() => send({ kind: 'text', text: text.trim() }), () => { setText(''); setUrgent(false); }); }}>
              <Field label="Or write a short note" value={text} set={setText} maxLength={240} placeholder="Chief guest is at Gate 2" />
              {d.can_priority && <Switch on={urgent} set={setUrgent}>Mark as urgent</Switch>}
              <Oops>{error}</Oops>
              <Acts><Submit busy={busy}>Send note</Submit></Acts>
            </Form>
          </Panel>
          {(mic.call || !!d.in_call_count) && <Panel title="Voice call">
            <Big>{call.on ? (call.linked ? `You're talking with ${call.linked} ${call.linked === 1 ? 'person' : 'people'}.` : others > 0 ? 'Connecting…' : 'Waiting for someone to join.') : others > 0 ? `${others} on a call now.` : 'Talk live with everyone on this channel.'}</Big>
            {mic.call ? <Acts>{call.on ? <><Btn small onClick={() => call.mute(!call.muted)}>{call.muted ? 'Unmute' : 'Mute'}</Btn><Btn go onClick={call.leave}>Leave call</Btn></> : <Btn busy={call.joining} onClick={call.join}>{others > 0 ? 'Join call' : 'Start a call'}</Btn>}</Acts> : <Small>Join from the website.</Small>}
          </Panel>}
        </Stack>
        <Stack>
          <Panel title="On this channel"><Rows>{d.online.map((p) => <Row key={p.id} lead={<Face id={p.id} />} title={p.me ? `${p.name} (you)` : p.name}
            end={<Tag is={p.in_call && !p.muted ? 'ok' : 'time'}>{p.in_call ? (p.muted ? 'Muted' : 'On call') : 'Listening'}</Tag>} />)}</Rows></Panel>
          <Panel title="Radio log">
            {d.transmissions.length ? <Rows>{d.transmissions.map((t) => <Row key={t.id} lead={<Face id={t.user_id} />}
              title={<Flex>{t.text || `Voice clip, ${Math.max(1, Math.round(t.duration_ms / 1000))} s`}{t.priority && <Tag is="bad">Urgent</Tag>}</Flex>} detail={`${t.by}, ${away(t.created_at)}`}
              end={t.has_audio ? <TextBtn onClick={() => play(t.id)}>{playing === t.id ? 'Playing' : 'Play'}</TextBtn> : null} />)}</Rows> : <None>Nothing yet. Send a code to test it.</None>}
            <TextLink href={`/events/${id}/chat`}>Crew chat</TextLink>
          </Panel>
        </Stack>
      </>}
    </Screen>
  );
}
