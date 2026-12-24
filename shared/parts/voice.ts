import { useEffect, useRef, useState } from 'react';
import { api, toast, useAct } from '@/lib/data';

/** Some networks need a relay for calls to get through. We only ask a public server what our own address looks like. */
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
const LONGEST = 30000;
type Signal = { id: number; from_user_id: number; kind: 'offer' | 'answer' | 'ice'; payload: string };
type Peer = { pc: RTCPeerConnection; sound: HTMLAudioElement; early: RTCIceCandidateInit[] };

/** The phone app has no microphone access, so both of these say no there. Checked after the page is up, because the server can't know. */
export function useMic() {
  const [can, set] = useState({ record: false, call: false });
  useEffect(() => {
    const mic = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
    set({ record: mic && typeof MediaRecorder !== 'undefined', call: mic && typeof RTCPeerConnection !== 'undefined' });
  }, []);
  return can;
}

/**
 * A voice call between everyone on a channel. Sound goes straight from browser to browser; Cleo only passes the
 * messages that set it up. Of any two people, the one with the higher id calls the other, so they never both ring at once.
 */
export function useCall(event: number, channel: string, me: number | undefined) {
  const [on, setOn] = useState(false);
  const [joining, setJoining] = useState(false);
  const [muted, setMuted] = useState(false);
  const [linked, setLinked] = useState(0);
  const quiet = useRef(false);
  const mic = useRef<MediaStream | null>(null);
  const here = useRef(true); // still on this page, on this channel
  const base = `/events/${event}/radio`;

  const mute = (v: boolean) => { quiet.current = v; setMuted(v); mic.current?.getAudioTracks().forEach((t) => { t.enabled = !v; }); };
  const join = async () => {
    if (joining || on) return;
    setJoining(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!here.current) return stream.getTracks().forEach((t) => t.stop()); // they left while the browser was asking
      mic.current = stream;
      mute(false);
      setOn(true);
    } catch { toast('Allow the microphone to join the call'); } finally { setJoining(false); }
  };

  useEffect(() => {
    here.current = true;
    return () => { here.current = false; setOn(false); }; // a new channel is a new call
  }, [event, channel]);

  useEffect(() => {
    const stream = mic.current;
    if (!on || !stream || me === undefined) return;
    const peers = new Map<number, Peer>();
    let after = -1;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const count = () => { if (!over) setLinked([...peers.values()].filter((p) => p.pc.connectionState === 'connected').length); };
    const say = (to: number, kind: Signal['kind'], what: unknown) => api.post(`${base}/signal`, { channel, to_user_id: to, kind, payload: JSON.stringify(what) });
    const drop = (id: number) => {
      const p = peers.get(id);
      if (!p) return;
      peers.delete(id);
      p.pc.close();
      p.sound.srcObject = null;
      count();
    };
    const meet = (id: number): Peer => {
      drop(id);
      const p: Peer = { pc: new RTCPeerConnection({ iceServers: ICE_SERVERS }), sound: new Audio(), early: [] };
      peers.set(id, p);
      stream.getTracks().forEach((t) => p.pc.addTrack(t, stream));
      p.pc.onicecandidate = (e) => { if (e.candidate) say(id, 'ice', e.candidate).catch(() => {}); };
      p.pc.ontrack = (e) => { p.sound.srcObject = e.streams[0]; p.sound.play().catch(() => {}); };
      p.pc.onconnectionstatechange = () => { if (p.pc.connectionState === 'failed' && peers.get(id) === p) drop(id); else count(); }; // the next round tries again
      return p;
    };
    const settle = async (p: Peer, d: RTCSessionDescriptionInit) => {
      await p.pc.setRemoteDescription(d);
      for (const c of p.early.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    };
    const hear = async (s: Signal) => {
      const what = JSON.parse(s.payload);
      if (s.kind === 'offer') {
        const p = meet(s.from_user_id);
        await settle(p, what);
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        await say(s.from_user_id, 'answer', p.pc.localDescription);
        return;
      }
      const p = peers.get(s.from_user_id);
      if (!p) return;
      if (s.kind === 'answer') { if (p.pc.signalingState === 'have-local-offer') await settle(p, what); }
      else if (p.pc.remoteDescription) await p.pc.addIceCandidate(what);
      else p.early.push(what); // an address can arrive before the call it belongs to
    };
    const round = async () => {
      try {
        const r = await api.post<{ on_call: number[]; last: number }>(`${base}/presence`, { channel, in_call: true, muted: quiet.current });
        if (after < 0) after = r.last;
        for (const id of [...peers.keys()]) if (!r.on_call.includes(id)) drop(id);
        for (const id of r.on_call) {
          if (over || id >= me || peers.has(id)) continue;
          const p = meet(id);
          try {
            await p.pc.setLocalDescription(await p.pc.createOffer());
            await say(id, 'offer', p.pc.localDescription);
          } catch { drop(id); }
        }
        for (const s of await api.get<Signal[]>(`${base}/signals?channel=${encodeURIComponent(channel)}&after=${after}`)) {
          after = s.id;
          if (!over) await hear(s).catch(() => {});
        }
      } catch { /* no signal: the next round tries again */ }
      if (!over) timer = setTimeout(round, 1500);
    };
    round();
    return () => {
      over = true;
      clearTimeout(timer);
      for (const id of [...peers.keys()]) drop(id);
      stream.getTracks().forEach((t) => t.stop()); // the microphone light goes off with the call
      mic.current = null;
      setLinked(0);
      api.post(`${base}/presence`, { channel, in_call: false, muted: false }).catch(() => {});
    };
  }, [on, me, base, channel]);

  return { on, joining, muted, linked, join, leave: () => setOn(false), mute };
}

/** Record a clip and send it. It stops by itself after half a minute, and leaving the page throws it away. */
export function useTalk(send: (clip: { mime_type: string; duration_ms: number; audio_b64: string }) => Promise<unknown>) {
  const [ms, setMs] = useState<number | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const asking = useRef(false);
  const gone = useRef(false);
  const latest = useRef(send);
  latest.current = send;
  const { act, error, busy } = useAct();
  const start = async () => {
    if (asking.current || rec.current) return;
    asking.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const off = () => stream.getTracks().forEach((t) => t.stop());
      if (gone.current) return off();
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      const parts: Blob[] = [];
      const began = Date.now();
      const tick = setInterval(() => { setMs(Date.now() - began); if (Date.now() - began >= LONGEST && r.state === 'recording') r.stop(); }, 200);
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = async () => {
        clearInterval(tick);
        off();
        rec.current = null;
        if (gone.current) return;
        setMs(null);
        const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
        let raw = '';
        for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
        act(() => latest.current({ mime_type: r.mimeType || 'audio/webm', duration_ms: Date.now() - began, audio_b64: btoa(raw) }), 'Sent');
      };
      rec.current = r;
      setMs(0);
      r.start();
    } catch { toast('Allow the microphone to talk on the radio'); } finally { asking.current = false; }
  };
  useEffect(() => { gone.current = false; return () => { gone.current = true; rec.current?.stop(); }; }, []);
  return { ms, start, stop: () => rec.current?.stop(), error, busy };
}
