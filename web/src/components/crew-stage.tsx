'use client';
import { type CrewSpot, first, lookFor } from '@cleo/shared';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Spring } from '@/lib/spring';
import { useWidth } from './bunting';
import { Figure } from './ui';

/** People jump between the working platform and the ground as time moves. */
export function CrewStage({ spots, choose, chosen }: { spots: CrewSpot[]; choose: (id: number) => void; chosen: number | null }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const size = W < 700 ? 0.62 : 0.8;
  const most = Math.max(3, Math.floor(W / (W < 700 ? 62 : 96)));
  const rows = { work: spots.filter((s) => s.where === 'work'), free: spots.filter((s) => s.where === 'free') };
  const hidden = Math.max(0, rows.work.length - most) + Math.max(0, rows.free.length - most);
  return (
    <div className="set" ref={ref}>
      <div className="tier" style={{ top: 140, height: 50, left: '-100vw', right: '-100vw' }} />
      <span className="tn" style={{ top: 8, left: 20 }}>On a job up here, free below{hidden > 0 && `. ${hidden} more don't fit`}</span>
      {W > 0 && (['work', 'free'] as const).flatMap((k) => { const list = rows[k].slice(0, most); const gap = Math.min(118, (W - 16) / Math.max(1, list.length)); return list.map((s, i) => <Jumper key={s.id} s={s} x={W / 2 + (i - (list.length - 1) / 2) * gap} y={k === 'work' ? 140 - 126 * size : 272 - 126 * 0.62} size={k === 'work' ? size : 0.62} gap={gap} choose={choose} on={chosen === s.id} />); })}
    </div>
  );
}
function Jumper({ s, x, y, size, gap, choose, on }: { s: CrewSpot; x: number; y: number; size: number; gap: number; choose: (id: number) => void; on: boolean }) {
  const el = useRef<HTMLButtonElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const sp = useRef<{ x: Spring; y: Spring }>(undefined);
  useLayoutEffect(() => {
    const draw = () => { const p = sp.current; if (p && el.current) { el.current.style.transform = `translate(${p.x.x}px,${p.y.x}px) scale(${size})`; } };
    if (!sp.current) { sp.current = { x: new Spring(x, draw), y: new Spring(y, draw, 'drop') }; draw(); }
    sp.current.x.cb = sp.current.y.cb = draw;
    sp.current.x.to(x);
    sp.current.y.to(y, sp.current.y.t !== y ? -420 : undefined);
    draw();
  }, [x, y, size]);
  useEffect(() => () => { sp.current?.x.hold(); sp.current?.y.hold(); }, []);
  return <>
    <button ref={el} type="button" className={`per ${on ? 'wave' : ''}`} aria-label={`${s.name}, ${s.note ?? 'free'}`} onClick={() => choose(s.id)}><Figure look={lookFor(s.id)} /></button>
    <span ref={tag} className="who" style={{ left: x, top: s.where === 'work' ? 147 : 286, maxWidth: gap, overflow: 'hidden', textOverflow: 'ellipsis' }}>{first(s.name)}{s.note && <small style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.note}</small>}</span>
  </>;
}

