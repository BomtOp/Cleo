import type { Club } from '@cleo/shared';

const RANK: Record<string, number> = { member: 1, lead: 2, president: 3 };
export const atLeast = (club: Club | undefined, role: string) => (RANK[club?.my_role ?? ''] ?? 0) >= RANK[role];
