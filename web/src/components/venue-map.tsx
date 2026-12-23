'use client';
import type { Status, Zone } from '@cleo/shared';
import { type CSSProperties, type PointerEvent as Press, useRef, useState } from 'react';
import { clamp } from '@/lib/spring';
import { Mark } from './ui';

type Props = { zones: (Zone & { mark: Status })[]; chosen?: number; choose: (id: number) => void; edit: boolean; move: (id: number, x: number, y: number) => Promise<unknown> };
/** The venue from above. Positions are percentages, so it fits any screen. */
export function VenueMap({ zones, chosen, choose, edit, move }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<{ id: number; x: number; y: number } | null>(null);
  function grab(e: Press<HTMLButtonElement>, z: Zone) {
    if (!edit) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const [x0, y0, r] = [e.clientX, e.clientY, box.current!.getBoundingClientRect()];
    const at = (q: PointerEvent) => ({ id: z.id, x: Math.round(clamp(z.x + ((q.clientX - x0) / r.width) * 100, 0, 100 - z.w)), y: Math.round(clamp(z.y + ((q.clientY - y0) / r.height) * 100, 0, 100 - z.h)) });
    el.onpointermove = (q) => setHeld(at(q));
    el.onpointerup = el.onpointercancel = async (q) => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
      const end = at(q);
      if (end.x !== z.x || end.y !== z.y) await move(z.id, end.x, end.y);
      setHeld(null);
    };
  }
  return <div className="map" ref={box}>{zones.map((z) => {
    const p = held?.id === z.id ? held : z;
    return <button key={z.id} type="button" className={`zone ${z.mark === 'bad' ? 'bad' : ''}`} aria-pressed={chosen === z.id} style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${z.w}%`, height: `${z.h}%`, cursor: edit ? 'grab' : 'pointer' }} onPointerDown={(e) => grab(e, z)} onClick={() => choose(z.id)}>
      <span style={{ display: 'flex', gap: 5 }}><Mark is={z.mark} />{z.name}</span>{z.crowd?.count != null && <i style={{ '--f': `${Math.min(100, (z.crowd.count / z.crowd.capacity) * 100)}%` } as CSSProperties} />}
    </button>;
  })}</div>;
}
