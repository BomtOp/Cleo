'use client';
import { type ApiError, away, plural, status, timeFull } from '@cleo/shared';
import { useCallback, useState } from 'react';
import { Scanner } from '@/components/scanner';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, Field, Form, Good, H2, None, Oops, Panel, Row, Rows, Stack, Submit, Switch, Tag, TextBtn } from '@/components/ui';
import { api, refresh, share, useAct, useApi, useEvent } from '@/lib/data';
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
  const door = useAct();
  const list = guests.data ?? [];
  const seats = list.filter((g) => g.status === 'confirmed');
  const walked = event.data?.walk_ins ?? 0;
  const inside = seats.filter((g) => g.checked_in_at).length + walked;

  const beep = (ok: boolean) => {
    try {
      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ok ? 'sine' : 'sawtooth';
      osc.frequency.value = ok ? 880 : 180;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (ok ? 0.12 : 0.22));
      osc.onended = () => { ctx.close(); }; // browsers allow only a few of these at once
    } catch { /* audio optional */ }
  };

  const check = useCallback(async (value: string) => {
    const c = value.trim();
    if (!c) return;
    try {
      const r = await api.post<{ name: string }>(`/events/${id}/check-in`, { code: c });
      beep(true);
      setSaid([true, `${r.name} is in.`]);
      setCode('');
      refresh();
    } catch (e) {
      beep(false);
      const at = (e as ApiError).detail?.at as string | undefined;
      setSaid([false, `${(e as Error).message}${at ? ` It was ${away(at)}, at ${timeFull(at)}. Ask to see their college ID.` : ''}`]);
    }
  }, [id]);
  const walkIn = () => door.act(() => api.post<{ walk_ins: number }>(`/events/${id}/door/walk-in`), (r) => { beep(true); setSaid([true, `One more in. ${plural(r.walk_ins, 'walk-in')} so far.`]); });
  const undoWalkIn = () => door.act(() => api.del(`/events/${id}/door/walk-in`), () => setSaid([true, 'Took one walk-in back.']));
  const link = () => share(`/e/${event.data!.slug}`, 'Link copied');
  return (
    <Screen title={manage ? `${inside} in, ${seats.length + walked - inside} to come` : 'At the door'} event={event.data} needs={manage ? [event, guests] : [event]}>
      <Form panel submit={() => { check(code); }}>
        <H2>At the door</H2>
        {cam && <Scanner found={check} fail={(m) => { setCam(false); setSaid([false, m]); }} />}
        <Field label="Ticket code" value={code} set={setCode} autoComplete="off" maxLength={40} hint="Under the QR on their ticket" />
        {said && (said[0] ? <Good>{said[1]}</Good> : <Oops>{said[1]}</Oops>)}
                <Acts><Btn small onClick={() => setCam(!cam)}>{cam ? 'Stop' : 'Scan'}</Btn><Submit go>Let them in</Submit></Acts>
      </Form>
      {manage && <Stack>
        <Panel title="No ticket?"><Big>{walked ? `${plural(walked, 'walk-in')} so far. Each one uses a seat.` : 'Count people in without a ticket. Each one uses a seat.'}</Big><Oops>{door.error}</Oops>
          <Acts>{!!walked && <Btn small busy={door.busy} onClick={undoWalkIn}>Take one back</Btn>}<Btn busy={door.busy} onClick={walkIn}>One more in</Btn></Acts></Panel>
        <Panel title="The event page"><Big>Anyone with the link can read it. Getting a seat needs an account.</Big>
          <Switch on={event.data!.registration_open} set={(v) => act(() => api.patch(`/events/${id}`, { registration_open: v }), v ? 'Sign-ups are open' : 'Sign-ups are closed')} note={`${event.data!.going} of ${event.data!.capacity} seats taken`}>Taking sign-ups</Switch>
          <Oops>{error}</Oops><Acts><Btn onClick={link}>Copy the page link</Btn></Acts></Panel>
        <Panel title="Guests">{list.length ? <Rows>{list.map((g) => { const [s, w] = status('other', g.status); return <Row key={g.id} title={g.name} end={<Tag is={g.checked_in_at ? 'ok' : g.status === 'confirmed' ? 'time' : s}>{g.checked_in_at ? `In at ${timeFull(g.checked_in_at)}` : g.status === 'confirmed' ? 'Has a seat' : w}</Tag>} />; })}</Rows> : <None>Nobody has signed up yet. Share the link above.</None>}</Panel>
      </Stack>}
      {!manage && <Panel><Big>Type the code or scan it. Each ticket works once.</Big><TextBtn onClick={link}>Copy the page link</TextBtn></Panel>}
    </Screen>
  );
}

