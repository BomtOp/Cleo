'use client';
import '@xyflow/react/dist/style.css';
import { type Plan, status, time } from '@cleo/shared';
import { Background, Controls, type Edge, Handle, MarkerType, type Node, type NodeProps, Position, ReactFlow } from '@xyflow/react';
import { useMemo } from 'react';
import { Mark } from './ui';

export type Glow = Record<number, 'bad' | 'risk'>;
type JobNode = Node<{ title: string; code: string; at: string; glow?: 'bad' | 'risk'; on: boolean }>;

const Job = ({ data }: NodeProps<JobNode>) => {
  const [s, w] = status('task', data.code);
  return <div className={`node ${data.glow ?? (s === 'ok' ? 'ok' : s === 'bad' ? 'bad' : '')} ${data.on ? 'sel' : ''}`}>
    <Handle type="target" position={Position.Left} isConnectable={false} />{data.title}<small><Mark is={s} />{data.at}, {w}</small><Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
};
const types = { job: Job };

/** Left to right by how many jobs come first; top to bottom by start time. */
export function layout(plan: Plan) {
  const tasks = plan.tasks.filter((t) => t.status !== 'cancelled');
  const depth = new Map<number, number>();
  const find = (id: number): number => {
    if (!depth.has(id)) {
      depth.set(id, 0); // the backend refuses loops; this keeps a bad answer from hanging the page
      depth.set(id, Math.max(0, ...plan.links.filter((l) => l.after === id).map((l) => find(l.before) + 1)));
    }
    return depth.get(id)!;
  };
  const rows: number[] = [];
  return tasks.map((t) => { const x = find(t.id); rows[x] = (rows[x] ?? -1) + 1; return { t, x: x * 240, y: rows[x] * 96 }; });
}

export default function PlanGraph({ plan, chosen, choose, glow }: { plan: Plan; chosen: number | null; choose: (id: number) => void; glow: Glow }) {
  const nodes = useMemo<JobNode[]>(() => layout(plan).map(({ t, x, y }) => ({
    id: String(t.id), type: 'job', position: { x, y }, ariaLabel: `${t.title}, ${status('task', t.status)[1]}`,
    data: { title: t.title, code: t.status, at: time(t.starts_at), glow: glow[t.id], on: t.id === chosen },
  })), [plan, chosen, glow]);
  const critical = new Set(plan.critical_path);
  const edges: Edge[] = plan.links.map((l) => {
    const hot = critical.has(l.before) && critical.has(l.after);
    return { id: `${l.before}-${l.after}`, source: String(l.before), target: String(l.after), animated: !!glow[l.after] && !!glow[l.before],
      style: { stroke: '#1B1830', strokeWidth: hot ? 4 : 2, strokeDasharray: l.kind === 'soft' ? '6 6' : undefined }, markerEnd: { type: MarkerType.ArrowClosed, color: '#1B1830' } };
  });
  return (
    <div className="graph">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={types} onNodeClick={(_, n) => choose(Number(n.id))} fitView minZoom={0.25} nodesDraggable={false} nodesConnectable={false} preventScrolling={false}>
        <Background color="#E9DDC0" gap={18} /><Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
