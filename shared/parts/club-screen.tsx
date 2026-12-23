'use client';
import type { Club } from '@cleo/shared';
import type { ComponentProps } from 'react';
import { Screen } from '@/components/screen';

const RANK: Record<string, number> = { member: 1, lead: 2, president: 3 };
export const atLeast = (club: Club | undefined, role: string) => (RANK[club?.my_role ?? ''] ?? 0) >= RANK[role];

/** Every page of a club: its name in the bar and its sections as tabs. */
export function ClubScreen({ club, ...rest }: { club?: Club } & Omit<ComponentProps<typeof Screen>, 'club' | 'tabs'>) {
  const base = `/clubs/${club?.id}`;
  const lead = atLeast(club, 'lead');
  const tabs: [string, string][] | undefined = club?.my_role ? [
    ['Club', base], ['Board', `${base}/board`], ['Kit', `${base}/assets`],
    ...(lead ? [['Recruitment', `${base}/recruitment`], ['Other clubs', `${base}/network`]] as [string, string][] : []),
    ['Handover', `${base}/handover`], ['Memory', `${base}/memory`],
  ] : undefined;
  return <Screen club={club} tabs={tabs} {...rest} />;
}
