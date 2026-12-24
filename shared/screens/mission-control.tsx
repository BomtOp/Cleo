'use client';
import { plural } from '@cleo/shared';
import { Screen } from '@/components/screen';
import { Acts, Big, Btn, None, Nums, Panel, Row, Rows, Small, Stack, Tag, TextLink } from '@/components/ui';
import { useApi, useEvent } from '@/lib/data';
import { useId } from '@/lib/route';

type MissionData = {
  event: { id: number; name: string; status: string; capacity: number };
  door: { confirmed: number; checked_in: number; walk_ins: number; pct: number };
  tasks: { done: number; active: number; blocked: number; open: number };
  incidents: { id: number; title: string; kind: string; status: string }[];
  alerts: { active: number; unacked_receipts: number };
  radio: { online: number; in_call: number };
};

/** Single-screen auto-updating Live Ops Mission Control for organisers. */
export default function MissionControl() {
  const id = useId();
  const event = useEvent(id);
  const read = useApi<MissionData>(`/events/${id}/mission-control`, 5000);

  const d = read.data;
  return (
    <Screen title="Mission control" event={event.data} needs={[event, read]}>
      <Stack>
        <Panel title="Right now">
          {d && (
            <Nums items={[
              [`${d.door.checked_in}/${d.door.confirmed}`, `Checked in (${d.door.pct}%)`],
              [d.tasks.done, 'Tasks done'],
              [d.tasks.blocked, 'Blocked'],
              [d.radio.in_call, 'In radio call'],
            ]} />
          )}
          <Rows>
            {([['Radio', 'radio', `${d?.radio.online ?? 0} listening`], ['Check-in', 'door', plural(d?.door.walk_ins ?? 0, 'walk-in')], ['Announce', 'alerts', 'Tell everyone, or one group'], ['Live Q&A', 'qa', 'Questions and polls']] as const).map(([name, page, detail]) => (
              <Row key={page} title={name} detail={detail} end={<TextLink href={`/events/${id}/${page}`}>Open</TextLink>} />
            ))}
          </Rows>
        </Panel>

        <Panel title="Problems">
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
          ) : <None>Nothing is wrong right now.</None>}
        </Panel>
      </Stack>

      <Stack>
        <Panel title="Alerts">
          <Big>{d?.alerts.active ? `${d.alerts.active} active alert${d.alerts.active === 1 ? '' : 's'}` : 'No active alerts'}</Big>
          <Small>{d?.alerts.unacked_receipts ? `${plural(d.alerts.unacked_receipts, 'person hasn’t', 'people haven’t')} confirmed yet.` : 'Nobody left to confirm.'}</Small>
          <Acts><Btn small href={`/events/${id}/alerts`}>Open alerts</Btn></Acts>
        </Panel>

        <Panel title="Tasks">
          {d && (
            <Rows>
              <Row title="Under way" end={<Tag is="ok">{d.tasks.active}</Tag>} />
              <Row title="Not started" end={<Tag is="time">{d.tasks.open}</Tag>} />
              <Row title="Blocked" end={<Tag is={d.tasks.blocked ? 'bad' : 'ok'}>{d.tasks.blocked}</Tag>} />
              <Row title="Done" end={<Tag is="ok">{d.tasks.done}</Tag>} />
            </Rows>
          )}
          <Acts><Btn small href={`/events/${id}/recap`}>View event recap</Btn></Acts>
        </Panel>
      </Stack>
    </Screen>
  );
}
