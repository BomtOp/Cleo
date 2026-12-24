'use client';
import type { Plan, Task } from '@cleo/shared';
import { useState } from 'react';
import { api, useAct, useApi } from '@/lib/data';
import { Acts, Field, Form, fromLocal, Oops, Pair, Submit, Switch, toLocal } from '@/components/ui';

/** Adds a job, or changes one. A change carries the version it started from, so two people can't overwrite each other. */
export function TaskForm({ id, plan, t, at, team }: { id: number; team?: number; plan: Pick<Plan, 'teams'>; t?: Task; at?: string }) {
  const skills = useApi<{ id: number; name: string }[]>('/skills');
  const from = t?.starts_at ?? at ?? new Date().toISOString();
  const [f, setF] = useState({
    title: t?.title ?? '', description: t?.description ?? '', criticality: t?.criticality ?? 'normal', team: String(t?.team_id ?? team ?? ''), skill: String(t?.skill_id ?? ''),
    people: String(t?.people_needed ?? 1), starts: toLocal(from), ends: toLocal(t?.ends_at ?? new Date(+new Date(from) + 30 * 6e4)), micro: t?.is_micro ?? false,
  });
  const { act, error, busy } = useAct();
  const milestone = Number(f.people) === 0;
  const body = {
    title: f.title.trim(), description: f.description, criticality: f.criticality, team_id: Number(f.team) || null, skill_id: Number(f.skill) || null, people_needed: Number(f.people),
    is_micro: f.micro, kind: t?.kind ?? (milestone ? 'milestone' : 'task'), owner_id: t?.owner_id ?? null, starts_at: f.starts && fromLocal(f.starts), ends_at: f.ends && fromLocal(f.ends),
  };
  return (
    <Form submit={() => { act((key) => (t ? api.put(`/events/${id}/tasks/${t.id}`, { ...body, version: t.version }) : api.post(`/events/${id}/tasks`, body, key)), t ? 'Saved' : `“${body.title}” is in the plan`).then((r) => r && !t && setF((x) => ({ ...x, title: '', description: '' }))); }}>
      <Field label="What needs doing?" value={f.title} set={(title) => setF({ ...f, title })} required maxLength={120} />
      <Pair><Field label="Starts" type="datetime-local" value={f.starts} set={(starts) => setF({ ...f, starts })} required /><Field label="Ends" type="datetime-local" value={f.ends} set={(ends) => setF({ ...f, ends })} required /></Pair>
      <Pair><Field label="People" type="number" min={0} max={100} value={f.people} set={(people) => setF({ ...f, people })} hint="0 makes it a milestone" /><Field label="How important?" value={f.criticality} set={(criticality) => setF({ ...f, criticality })} options={[['low', 'Nice to have'], ['normal', 'Normal'], ['high', 'Important'], ['critical', "Can't go on without it"]]} /></Pair>
      <Pair><Field label="Team" value={f.team} set={(team) => setF({ ...f, team })} options={[...(team ? [] : [['', 'No team'] as [string, string]]), ...plan.teams.map((x): [number, string] => [x.id, x.name])]} /><Field label="Skill" value={f.skill} set={(skill) => setF({ ...f, skill })} options={[['', 'Anyone'], ...(skills.data ?? []).map((x): [number, string] => [x.id, x.name])]} /></Pair>
      <Field label="Details (optional)" area value={f.description} set={(description) => setF({ ...f, description })} maxLength={1000} />
      <Switch on={f.micro} set={(micro) => setF({ ...f, micro })} note="Anyone suitable can take it without being asked">Small job</Switch>
      <Oops>{error}</Oops><Acts><Submit busy={busy}>{t ? 'Save changes' : 'Add the job'}</Submit></Acts>
    </Form>
  );
}
