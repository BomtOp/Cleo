'use client';
import { away, type RadioState } from '@cleo/shared';
import { useEffect, useRef, useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Chips, Face, Field, Flex, Form, None, Oops, P, Panel, Row, Rows, Small, Stack, Submit, Switch, Tag, TextLink } from '@/components/ui';
import { api, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

const CODES = ['Copy that', 'On my way', 'Need backup', 'Standby', 'All clear', 'Check mic'];
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** Crew Walkie-Talkie (Push-to-Talk voice clips + quick codes) and instant WebRTC team voice calls. */
export default function Radio() {
  const id = useId();
  const event = useEvent(id);
  const [channel, setChannel] = useState('all');
  const read = useApi<RadioState>(`/events/${id}/radio?channel=${encodeURIComponent(channel)}`);
  const [text, setText] = useState('');
  const [priority, setPriority] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recMs, setRecMs] = useState(0);
  const [inCall, setInCall] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const { act, error, busy } = useAct();

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef<number>(0);
  const streamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const audiosRef = useRef<Map<number, HTMLAudioElement>>(new Map());
  const lastSignalIdRef = useRef<number>(0);

  const data = read.data;
  const canRecord = typeof window !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  const canCall = typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  // Poll radio channel every 4s for fresh transmissions and presence.
  useEffect(() => {
    const t = setInterval(() => { read.mutate(); }, 4000);
    return () => clearInterval(t);
  }, [channel]);

  // Recording timer
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecMs(Date.now() - recStartRef.current), 150);
    return () => clearInterval(t);
  }, [recording]);

  const stopCall = () => {
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    audiosRef.current.forEach((a) => { a.pause(); a.srcObject = null; });
    audiosRef.current.clear();
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setInCall(false);
    setMuted(false);
    api.post(`/events/${id}/radio/presence`, { channel, in_call: false, muted: false }).catch(() => {});
  };

  // Clean up call when switching channels or unmounting.
  useEffect(() => () => { if (inCall) stopCall(); }, [channel]);

  const getOrCreatePeer = (remoteId: number, localStream: MediaStream) => {
    let pc = peersRef.current.get(remoteId);
    if (pc) return pc;
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    localStream.getTracks().forEach((tr) => pc!.addTrack(tr, localStream));
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        api.post(`/events/${id}/radio/signal`, {
          channel, to_user_id: remoteId, kind: 'ice', payload: JSON.stringify(ev.candidate),
        }).catch(() => {});
      }
    };
    pc.ontrack = (ev) => {
      let el = audiosRef.current.get(remoteId);
      if (!el) {
        el = new Audio();
        el.autoplay = true;
        audiosRef.current.set(remoteId, el);
      }
      el.srcObject = ev.streams[0];
      el.play().catch(() => {});
    };
    peersRef.current.set(remoteId, pc);
    return pc;
  };

  // While in a live call, keep presence alive, initiate offers to lower-id peers, and poll signals.
  useEffect(() => {
    if (!inCall || !streamRef.current || !data) return;
    const localStream = streamRef.current;
    const meId = data.me.id;

    // Connect to peers already in call (higher user_id initiates offer to avoid glare).
    for (const p of data.online) {
      if (p.in_call && !p.me && !peersRef.current.has(p.id) && meId > p.id) {
        const pc = getOrCreatePeer(p.id, localStream);
        pc.createOffer().then((offer) => pc.setLocalDescription(offer).then(() =>
          api.post(`/events/${id}/radio/signal`, {
            channel, to_user_id: p.id, kind: 'offer', payload: JSON.stringify(offer),
          })
        )).catch(() => {});
      }
    }

    const t = setInterval(async () => {
      try {
        await api.post(`/events/${id}/radio/presence`, { channel, in_call: true, muted });
        const sigs = await api.get<{ id: number; from_user_id: number; kind: 'offer' | 'answer' | 'ice'; payload: string }[]>(
          `/events/${id}/radio/signals?channel=${encodeURIComponent(channel)}&after=${lastSignalIdRef.current}`
        );
        for (const s of sigs) {
          lastSignalIdRef.current = Math.max(lastSignalIdRef.current, s.id);
          const pc = getOrCreatePeer(s.from_user_id, localStream);
          const parsed = JSON.parse(s.payload);
          if (s.kind === 'offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(parsed));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await api.post(`/events/${id}/radio/signal`, {
              channel, to_user_id: s.from_user_id, kind: 'answer', payload: JSON.stringify(answer),
            });
          } else if (s.kind === 'answer') {
            await pc.setRemoteDescription(new RTCSessionDescription(parsed));
          } else if (s.kind === 'ice') {
            await pc.addIceCandidate(new RTCIceCandidate(parsed));
          }
        }
      } catch { /* retry next tick */ }
    }, 1500);
    return () => clearInterval(t);
  }, [inCall, muted, channel, data?.online.length]);

  const joinCall = async () => {
    if (!canCall) return toast('Voice calls need a browser with microphone access');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      lastSignalIdRef.current = 0;
      await api.post(`/events/${id}/radio/presence`, { channel, in_call: true, muted: false });
      setInCall(true);
      setMuted(false);
      toast('Joined live channel call');
      read.mutate();
    } catch {
      toast('Microphone permission is needed to join the call');
    }
  };

  const toggleMute = () => {
    const next = !muted;
    streamRef.current?.getAudioTracks().forEach((tr) => { tr.enabled = !next; });
    setMuted(next);
    api.post(`/events/${id}/radio/presence`, { channel, in_call: true, muted: next }).catch(() => {});
  };

  const startTalk = async () => {
    if (!canRecord) return toast('Voice recording is not supported in this browser');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const duration_ms = Math.max(200, Date.now() - recStartRef.current);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        const buf = new Uint8Array(await blob.arrayBuffer());
        const audio_b64 = bytesToBase64(buf);
        act(
          () => api.post(`/events/${id}/radio/transmit`, {
            channel, kind: 'voice', text: text.trim(), priority, mime_type: blob.type || 'audio/webm', duration_ms, audio_b64,
          }),
          () => { setText(''); toast('Transmitted'); },
        );
      };
      recorderRef.current = rec;
      recStartRef.current = Date.now();
      setRecMs(0);
      setRecording(true);
      rec.start();
    } catch {
      toast('Allow microphone access to use push-to-talk');
    }
  };

  const stopTalk = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const sendCode = (code: string) => act(
    () => api.post(`/events/${id}/radio/transmit`, { channel, kind: 'code', text: code, priority }),
    `Sent “${code}”`,
  );

  const sendText = () => {
    if (!text.trim()) return;
    act(
      () => api.post(`/events/${id}/radio/transmit`, { channel, kind: 'text', text: text.trim(), priority }),
      () => setText(''),
    );
  };

  const playClip = (txId: number) => {
    if (typeof window === 'undefined') return;
    setPlayingId(txId);
    const audio = new Audio(`/api/events/${id}/radio/audio/${txId}`);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => { setPlayingId(null); toast('Could not play clip'); };
    audio.play().catch(() => { setPlayingId(null); toast('Could not play clip'); });
  };

  const activeLabel = data?.channels.find((c) => c.id === channel)?.label ?? 'CH 1 · All crew';

  return (
    <Screen title="Team Radio" event={event.data} needs={[event, read]}>
      <Stack>
        <Panel title="Channel tuner">
          <Chips
            list={(data?.channels ?? []).map((c) => c.label)}
            on={[activeLabel]}
            flip={(label) => {
              const hit = data?.channels.find((c) => c.label === label);
              if (hit && hit.id !== channel) {
                if (inCall) stopCall();
                setChannel(hit.id);
              }
            }}
          />
          <Small>{data?.online.length ?? 0} crew tuned in · {data?.in_call_count ?? 0} on live voice call</Small>
        </Panel>

        <Panel title="Push-to-Talk walkie-talkie">
          <Big>{recording ? `On air… ${(recMs / 1000).toFixed(1)}s` : `Ready on ${activeLabel}`}</Big>
          <Acts>
            {recording ? (
              <Btn go onClick={stopTalk}>Stop &amp; transmit</Btn>
            ) : (
              <Btn go busy={busy} onClick={startTalk}>Hold / tap to talk</Btn>
            )}
          </Acts>
          <Small>Quick radio codes (one tap):</Small>
          <Chips list={CODES} on={[]} flip={sendCode} />
          <Form submit={sendText}>
            <Field label="Or send a short radio note" value={text} set={setText} maxLength={240} placeholder="e.g. Chief guest arriving at Gate 2" />
            {data?.can_priority && <Switch on={priority} set={setPriority}>Priority break-in (organiser)</Switch>}
            <Oops>{error}</Oops>
            <Acts><Submit busy={busy}>Send note</Submit></Acts>
          </Form>
        </Panel>

        <Panel title="Live voice call">
          <P>{inCall ? `You are live on ${activeLabel}. Anyone on this channel can hop in.` : 'Need a quick huddle? Start a live audio call with everyone on this channel.'}</P>
          <Acts>
            {inCall ? (
              <>
                <Btn small onClick={toggleMute}>{muted ? 'Unmute mic' : 'Mute mic'}</Btn>
                <Btn go onClick={stopCall}>Leave call</Btn>
              </>
            ) : (
              <Btn go onClick={joinCall}>{data?.in_call_count ? `Join call (${data.in_call_count} live)` : 'Start channel call'}</Btn>
            )}
          </Acts>
        </Panel>
      </Stack>

      <Stack>
        <Panel title="On this channel">
          {data?.online.length ? (
            <Rows>
              {data.online.map((p) => (
                <Row
                  key={p.id}
                  lead={<Face id={p.id} />}
                  title={p.me ? `${p.name} (you)` : p.name}
                  end={p.in_call ? <Tag is={p.muted ? 'time' : 'ok'}>{p.muted ? 'In call · Muted' : 'In call · Live'}</Tag> : <Tag is="time">Listening</Tag>}
                />
              ))}
            </Rows>
          ) : <None>Nobody else tuned in yet.</None>}
        </Panel>

        <Panel title="Radio log">
          {data?.transmissions.length ? (
            <Rows>
              {data.transmissions.map((t) => (
                <Row
                  key={t.id}
                  lead={<Face id={t.user_id} />}
                  title={<Flex>{t.priority && <Tag is="bad">PRIORITY</Tag>}{t.kind === 'voice' ? (t.text || `Voice clip (${(t.duration_ms / 1000).toFixed(1)}s)`) : t.text}</Flex>}
                  detail={`${t.by} · ${away(t.created_at)}`}
                  end={t.has_audio ? <Btn small go={playingId === t.id} onClick={() => playClip(t.id)}>{playingId === t.id ? 'Playing…' : '▶ Play'}</Btn> : <Tag is="time">{t.kind === 'code' ? 'Code' : 'Note'}</Tag>}
                />
              ))}
            </Rows>
          ) : <None>Channel is quiet. Tap a quick code or transmit a voice clip.</None>}
          <TextLink href={`/events/${id}/chat`}>Open crew text chat</TextLink>
        </Panel>
      </Stack>
    </Screen>
  );
}
