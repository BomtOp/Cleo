'use client';
import { type ApiError, away, status, timeFull } from '@cleo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Good, None, Oops, Panel, Row, Rows, Switch, Tag, TextBtn } from '@/components/ui';
import { api, refresh, toast, useAct, useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type Guest = { id: number; name: string; status: string; checked_in_at: string | null };

export default function Door() {
  const id = useId();
  const event = useEvent(id);
  const manage = ['lead', 'organiser'].includes(event.data?.my_role ?? '');
  const guests = useApi<Guest[]>(manage ? `/events/${id}/registrations` : null);
  const [code, setCode] = useState('');
  const [said, setSaid] = useState<[boolean, string] | null>(null);
  const [cam, setCam] = useState(false);
  const { act, error } = useAct();
  const input = useRef<HTMLDivElement>(null);
  const list = guests.data ?? [];
  const seats = list.filter((g) => g.status === 'confirmed');
  const inside = seats.filter((g) => g.checked_in_at).length;

  const check = useCallback(async (value: string) => {
    const c = value.trim();
    if (!c) return;
    try {
      const r = await api.post<{ name: string }>(`/events/${id}/check-in`, { code: c });
      setSaid([true, `${r.name} is in.`]);
      setCode('');
      refresh();
    } catch (e) {
      const at = (e as ApiError).detail?.at as string | undefined;
      setSaid([false, `${(e as Error).message}${at ? ` It was ${away(at)}, at ${timeFull(at)}. Ask to see their college ID.` : ''}`]);
    }
    input.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [id]);
  const share = async () => { const url = `${location.origin}/e/${event.data!.slug}`; try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link', url); } };
  return (
    <Screen title={manage ? `${inside} in, ${seats.length - inside} to come` : 'At the door'} event={event.data} needs={manage ? [event, guests] : [event]}>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); check(code); }}>
        <h2>At the door</h2>
        {cam && <Scanner found={check} fail={(m) => { setCam(false); setSaid([false, m]); }} />}
        <div ref={input}><Field label="Ticket code" value={code} set={setCode} autoComplete="off" maxLength={40} hint="Under the QR on their ticket" /></div>
        <div role="alert">{said && (said[0] ? <Good>{said[1]}</Good> : <Oops>{said[1]}</Oops>)}</div>
        <Acts><Btn small onClick={() => setCam(!cam)}>{cam ? 'Stop' : 'Scan'}</Btn><button className="btn go">Let them in</button></Acts>
      </form>
      {manage && <div className="stack">
        <Panel title="The event page"><p className="big">Anyone with the link can read it. Getting a seat needs an account.</p>
          <Switch on={event.data!.registration_open} set={(v) => act(() => api.patch(`/events/${id}`, { registration_open: v }), v ? 'Sign-ups are open' : 'Sign-ups are closed')} note={`${event.data!.going} of ${event.data!.capacity} seats taken`}>Taking sign-ups</Switch>
          <Oops>{error}</Oops><Acts><Btn onClick={share}>Copy the page link</Btn></Acts></Panel>
        <Panel title="Guests">{list.length ? <Rows>{list.map((g) => { const [s, w] = status('other', g.status); return <Row key={g.id} title={g.name} end={<Tag is={g.checked_in_at ? 'ok' : g.status === 'confirmed' ? 'time' : s}>{g.checked_in_at ? `In at ${timeFull(g.checked_in_at)}` : g.status === 'confirmed' ? 'Has a seat' : w}</Tag>} />; })}</Rows> : <None>Nobody has signed up yet. Share the link above.</None>}</Panel>
      </div>}
      {!manage && <Panel><p className="big">Type the code or scan it. Each ticket works once.</p><TextBtn onClick={share}>Copy the page link</TextBtn></Panel>}
    </Screen>
  );
}

/** Uses the browser's own QR reader where it has one (Chrome on Android). Elsewhere, people type the code. */
function Scanner({ found, fail }: { found: (code: string) => void; fail: (why: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const on = useRef({ found, fail });
  on.current = { found, fail };
  useEffect(() => {
    let stream: MediaStream | undefined;
    let stop = false;
    let last = '';
    (async () => {
      const Reader = (window as any).BarcodeDetector;
      if (!Reader) return on.current.fail("This browser can't read QR codes. Type the code, or use the phone app.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
      } catch { return on.current.fail("Can't open the camera. Allow it in your browser, or type the code."); }
      const reader = new Reader({ formats: ['qr_code'] });
      while (!stop) {
        const [hit] = await reader.detect(video.current!).catch(() => []);
        if (hit && hit.rawValue !== last) { last = hit.rawValue; on.current.found(last); }
        await new Promise((r) => setTimeout(r, 250));
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return <video ref={video} className="cam" muted playsInline aria-label="Camera" />;
}
