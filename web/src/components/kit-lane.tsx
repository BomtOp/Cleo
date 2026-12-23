'use client';
import { INK, type Resource, time, timeFull } from '@cleo/shared';
import { useEffect, useRef } from 'react';
import { clamp, drag, rub, Spring } from '@/lib/spring';

const art = (r: Resource) => (r.kind === 'venue' ? '<path d="M6 30L36 8l30 22v34H6z" fill="#fff"/><path d="M28 64V44h16v20z" fill="#27A8FF"/>'
  : /project|screen/.test(r.category) ? '<path d="M8 26h56v30H8z" fill="#fff"/><circle cx="48" cy="41" r="10" fill="#27A8FF"/><path d="M16 36h14M16 44h14M16 56v8M56 56v8"/>'
  : /sound|speaker|audio|mic/.test(r.category) ? '<path d="M8 12h24v52H8zM40 12h24v52H40z" fill="#fff"/><circle cx="20" cy="46" r="8" fill="#27A8FF"/><circle cx="52" cy="46" r="8" fill="#27A8FF"/><circle cx="20" cy="26" r="4"/><circle cx="52" cy="26" r="4"/>'
  : /camera/.test(r.category) ? '<path d="M8 22h12l5-8h22l5 8h12v38H8z" fill="#fff"/><circle cx="36" cy="40" r="12" fill="#27A8FF"/>'
  : '<path d="M8 26h56v36H8zM26 26V14h20v12" fill="#fff"/><path d="M8 42h56M32 38h8v8h-8z" fill="#27A8FF"/>');

/** Things standing on the ground. The chosen one is bigger. */
export const Shelf = ({ items, chosen, choose }: { items: Resource[]; chosen?: number; choose: (id: number) => void }) => (
  <div className="set">{items.map((x, i) => <button key={x.id} type="button" className="thing" style={{ left: `calc(${(100 / items.length) * (i + 0.5)}% - 48px)`, height: 150, paddingTop: 29 }} aria-pressed={x.id === chosen} onClick={() => choose(x.id)}>
    <svg viewBox="0 0 72 72" fill="none" stroke={INK} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden style={{ transform: x.id === chosen ? 'scale(1.22)' : 'none', transformOrigin: '50% 90%', transition: 'transform .28s cubic-bezier(.3,1.5,.5,1)' }} dangerouslySetInnerHTML={{ __html: art(x) }} /><span>{x.name}</span></button>)}</div>
);

type Lane = { from: number; to: number; len: number; step: number; at: number; set: (t: number) => void; snap: (t: number) => number; bad: boolean; can: boolean; say: string; taken: { id: number; from: number; to: number; name: string }[] };
/** Slide your block along the day. Let go on someone else's booking and it hops to the nearest gap. */
export function LaneBar({ from, to, len, step, at, set, snap, bad, can, say, taken }: Lane) {
  const bar = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(undefined);
  const held = useRef(false);
  const now = useRef({ at, set, snap });
  now.current = { at, set, snap };
  const pct = (t: number) => clamp(((t - from) / (to - from)) * 100, 0, 100);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const full = () => el.parentElement!.clientWidth;
    const px = (t: number) => ((t - from) / (to - from)) * full();
    const sp = (spring.current = new Spring(px(now.current.at), (x) => { el.style.transform = `translateX(${x}px)`; }, 'drop'));
    sp.set(sp.x);
    let x0 = 0;
    const stop = drag(el, {
      sideways: true, start: () => { x0 = sp.x; sp.hold(); },
      move: (dx) => { held.current = true; const hi = full() - el.offsetWidth; let x = x0 + dx; if (x < 0) x = rub(x, 80); if (x > hi) x = hi + rub(x - hi, 80); sp.set(x); now.current.set(clamp(from + Math.round(((x / full()) * (to - from)) / step) * step, from, to - len)); },
      end: (v) => { held.current = false; const t = now.current.snap(now.current.at); now.current.set(t); sp.to(px(t), v); },
    });
    const resize = () => sp.set(px(now.current.at));
    addEventListener('resize', resize);
    return () => { stop(); sp.hold(); removeEventListener('resize', resize); };
  }, [from, to, len, step, can]);
  useEffect(() => { if (!held.current && bar.current) spring.current?.to(((at - from) / (to - from)) * bar.current.parentElement!.clientWidth); }, [at, from, to]);
  return <>
    <div className="lane">
      {taken.map((b) => <div key={b.id} className="taken" title={`${b.name}, ${time(new Date(b.from))} to ${timeFull(new Date(b.to))}`} style={{ left: `${pct(b.from)}%`, width: `${pct(b.to) - pct(b.from)}%` }}>{b.name}</div>)}
      {can && <div ref={bar} className={`mine ${bad ? 'bad' : ''}`} tabIndex={0} role="slider" aria-label="Your booking start time" aria-valuemin={0} aria-valuemax={(to - len - from) / step} aria-valuenow={(at - from) / step} aria-valuetext={say}
        style={{ width: `${(len / (to - from)) * 100}%` }} onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); set(clamp(at + d * step, from, to - len)); } }}>New</div>}
    </div>
    <div className="ends" style={{ marginTop: 6 }}><span>{timeFull(new Date(from))}</span><span>{timeFull(new Date(to))}</span></div>
  </>;
}
