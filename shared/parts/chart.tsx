'use client';
import { type ReactNode } from 'react';
import { Branch, Face, NameLink, None, Row, Rows, Tree } from '@/components/ui';

export type Post = { id: number; level?: string; title: string; user_id: number; name: string; photo: string; department: string; reports_to: number | null; responsibilities: string; can_edit: boolean; team_id?: number | null };

/** Who answers to whom, drawn as a tree. Works for an event and for a club. */
export function Chart({ posts, extra }: { posts: Post[]; extra?: (p: Post) => ReactNode }) {
  const ids = new Set(posts.map((p) => p.id));
  const under = (id: number | null) => posts.filter((p) => (id === null ? !p.reports_to || !ids.has(p.reports_to) : p.reports_to === id));
  const count = (id: number): number => under(id).reduce((n, p) => n + 1 + count(p.id), 0);
  const draw = (p: Post): ReactNode => {
    const kids = under(p.id);
    return <Branch key={p.id} under={count(p.id)} wide={kids.length > 2} card={<Rows><Row lead={<Face id={p.user_id} photo={p.photo} />} title={<NameLink href={`/people/${p.user_id}`}>{p.name}</NameLink>} detail={[p.title, p.responsibilities].filter(Boolean).join('. ')} end={extra?.(p)} /></Rows>}>{kids.map(draw)}</Branch>;
  };
  return posts.length ? <Tree>{under(null).map(draw)}</Tree> : <None>Nobody has a place yet.</None>;
}
