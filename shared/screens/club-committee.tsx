'use client';
import { plural } from '@cleo/shared';
import { useState } from 'react';
import { Chart, type Post } from '../parts/chart';
import { Screen } from '@/components/screen';
import { Acts, Btn, Field, Oops, Panel, Small, Stack, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useClub } from '@/lib/data';
import { useId } from '@/lib/route';

type Data = { label: string; can_manage: boolean; posts: Post[] };
export default function ClubCommittee() {
  const id = useId();
  const club = useClub(id);
  const read = useApi<Data>(`/clubs/${id}/committee`);
  const [edit, setEdit] = useState<Post | null>(null);
  const d = read.data;
  return <Screen title={d?.label ? `${plural(d.posts.length, 'place')}, ${d.label}` : 'Committee'} club={club.data} needs={[club, read]} wide>{d && club.data && <>
    <Stack><Chart posts={d.posts} extra={(p) => (d.can_manage ? <TextBtn onClick={() => setEdit(p)}>Change</TextBtn> : null)} /></Stack>
    <Stack>{d.can_manage ? <Place key={edit?.id ?? 0} id={id} post={edit} posts={d.posts} members={club.data.members ?? []} close={() => setEdit(null)} /> : <Panel title="Changing it"><Small>The president decides who has which place.</Small></Panel>}</Stack></>}</Screen>;
}

function Place({ id, post, posts, members, close }: { id: number; post: Post | null; posts: Post[]; members: { user_id: number; name: string }[]; close: () => void }) {
  const [f, setF] = useState({ title: post?.title ?? '', user: String(post?.user_id ?? members[0]?.user_id ?? ''), department: post?.department ?? '', does: post?.responsibilities ?? '', boss: String(post?.reports_to ?? '') });
  const { act, error, busy } = useAct();
  const body = { title: f.title, user_id: Number(f.user), department: f.department, responsibilities: f.does, reports_to_id: Number(f.boss) || null };
  const save = () => act((key) => (post ? api.put(`/clubs/${id}/committee/${post.id}`, body) : api.post(`/clubs/${id}/committee`, body, key)), 'Saved').then((r) => { if (r) { close(); if (!post) setF({ ...f, title: '', does: '', department: '' }); } });
  return <Panel title={post ? `Change ${post.title}` : 'Add a place'}><Field label="Place" value={f.title} set={(title) => setF({ ...f, title })} maxLength={60} placeholder="Treasurer" />
    <Field label="Who?" value={f.user} set={(user) => setF({ ...f, user })} options={members.map((m) => [m.user_id, m.name])} /><Field label="Department (optional)" value={f.department} set={(department) => setF({ ...f, department })} maxLength={60} />
    <Field label="What they do (optional)" area value={f.does} set={(does) => setF({ ...f, does })} maxLength={500} /><Field label="Answers to" value={f.boss} set={(boss) => setF({ ...f, boss })} options={[['', 'The president'], ...posts.filter((p) => p.id !== post?.id).map((p): [number, string] => [p.id, `${p.name}, ${p.title}`])]} />
    <Oops>{error}</Oops><Acts>{post && <Btn small onClick={close}>Cancel</Btn>}<Btn go busy={busy} disabled={f.title.trim().length < 2 || !Number(f.user)} onClick={save}>{post ? 'Save' : 'Add it'}</Btn></Acts>
    {post && post.title.toLowerCase() !== 'president' && <Acts><Btn busy={busy} onClick={() => act(() => api.del(`/clubs/${id}/committee/${post.id}`), 'Taken off the chart').then((r) => r && close())}>Remove this place</Btn></Acts>}</Panel>;
}
