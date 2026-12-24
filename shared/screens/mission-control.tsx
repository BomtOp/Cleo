'use client';
import { useEffect } from 'react';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, None, Nums, Panel, Row, Rows, Small, Stack, Tag, TextLink } from '@/components/ui';
import { useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type MissionData = {
  event: { id: number; name: string; status: string; capacity: number };
  door: { confirmed: number; checked_in: number; pct: number };
  tasks: { done: number; active: number; blocked: number; open: number };
  incidents: { id: number; title: string; kind: string; status: string }[];
  alerts: { active: number; unacked_receipts: number };
  radio: { online: number; in_call: number };
};

/** Single-screen auto-updating Live Ops Mission Control for organisers. */
export default function MissionControl() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<MissionData>(`/events/${id}/mission-control`);

  useEffect(() => {
    const t = setInterval(() => { read.mutate(); }, 5000);
    return () => clearInterval(t);
  }, [id]);

  const d = read.data;
  return (
    <Screen title="Mission Control" event={event.data} needs={[event, read]}>
      <Stack>
        <Panel title="Live pulse (auto-refreshes every 5s)">
          {d && (
            <Nums items={[
              [`${d.door.checked_in}/${d.door.confirmed}`, `Checked in (${d.door.pct}%)`],
              [d.tasks.done, 'Posts done'],
              [d.tasks.blocked, 'Blocked'],
              [d.radio.in_call, 'In radio call'],
            ]} />
          )}
          <Acts>
            <Btn go href={`/events/${id}/radio`}>Team Radio ({d?.radio.online ?? 0} online)</Btn>
            <Btn small href={`/events/${id}/door`}>Door scanner</Btn>
            <Btn small href={`/events/${id}/alerts`}>Broadcasts</Btn>
            <Btn small href={`/events/${id}/qa`}>Live Q&amp;A</Btn>
          </Acts>
        </Panel>

        <Panel title="Open incidents">
          {d?.incidents.length ? (
            <Rows>
              {d.incidents.map((inc) => (
                <Row
                  key={inc.id}
                  title={inc.title}
                  detail={inc.kind}
                  end={<TextLink href={`/events/${id}/incidents/${inc.id}`}>Fix</TextLink>}
                />
              ))}
            </Rows>
          ) : <None>All clear — no open incidents right now.</None>}
        </Panel>
      </Stack>

      <Stack>
        <Panel title="Alerts & read receipts">
          <Big>{d?.alerts.active ? `${d.alerts.active} active alert${d.alerts.active === 1 ? '' : 's'}` : 'Calm — no active alerts'}</Big>
          <Small>{d?.alerts.unacked_receipts ? `${d.alerts.unacked_receipts} people haven't confirmed yet.` : 'Everyone who needed to confirm has done so.'}</Small>
          <Acts><Btn small href={`/events/${id}/alerts`}>Manage alerts &amp; ping</Btn></Acts>
        </Panel>

        <Panel title="Posts & tents">
          {d && (
            <Rows>
              <Row title="Active / in progress" end={<Tag is="ok">{d.tasks.active}</Tag>} />
              <Row title="Waiting / open" end={<Tag is="time">{d.tasks.open}</Tag>} />
              <Row title="Blocked" end={<Tag is={d.tasks.blocked ? 'bad' : 'ok'}>{d.tasks.blocked}</Tag>} />
              <Row title="Completed" end={<Tag is="ok">{d.tasks.done}</Tag>} />
            </Rows>
          )}
          <Acts><Btn small href={`/events/${id}/recap`}>View event recap</Btn></Acts>
        </Panel>
      </Stack>
    </Screen>
  );
}
