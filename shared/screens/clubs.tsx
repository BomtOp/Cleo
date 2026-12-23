'use client';
import type { ClubRow } from '@cleo/shared';
import { ClubList } from '../parts/club-list';
import { Screen } from '@/components/screen';
import { Acts, Btn, Panel } from '@/components/ui';
import { useApi } from '@/lib/data';

export default function Clubs() {
  const read = useApi<ClubRow[]>('/clubs');
  return (
    <Screen title="Find your people" needs={[read]}>
      <Panel title="Every club">{read.data && <ClubList clubs={read.data} />}<Acts><Btn href="/clubs/new">Start a club</Btn></Acts></Panel>
    </Screen>
  );
}
