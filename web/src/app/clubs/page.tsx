'use client';
import { cap, type ClubRow, plural } from '@cleo/shared';
import Link from 'next/link';
import { Screen } from '@/components/screen';
import { Acts, Btn, None, Panel, Row, Rows, Tag } from '@/components/ui';
import { useApi } from '@/lib/data';

export default function Clubs() {
  const read = useApi<ClubRow[]>('/clubs');
  const mine = read.data?.filter((c) => c.my_role) ?? [];
  const rest = read.data?.filter((c) => !c.my_role) ?? [];
  const row = (c: ClubRow) => <Row key={c.id} title={<Link href={`/clubs/${c.id}`}>{c.name}</Link>} detail={`${c.tagline ? `${c.tagline}. ` : ''}${plural(c.members, 'member')}`} end={c.my_role ? <span className="tag">{cap(c.my_role)}</span> : c.recruiting ? <Tag is="ok">Taking people</Tag> : null} />;
  return (
    <Screen title={mine.length ? 'Your clubs' : 'Find your people'} needs={[read]}>
      <Panel title="Yours">{mine.length ? <Rows>{mine.map(row)}</Rows> : <None>You aren't in a club yet. Look for one that's taking people.</None>}<Acts><Btn href="/clubs/new">Start a club</Btn></Acts></Panel>
      <Panel title="On campus">{rest.length ? <Rows>{rest.map(row)}</Rows> : <None>You're in all of them.</None>}</Panel>
    </Screen>
  );
}
