'use client';
import { INK, mark, type Status } from '@cleo/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp, Spring } from '@/lib/spring';

export type Pole = { name: string; is: Status };

/** Width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const watch = new ResizeObserver(() => set(el.clientWidth));
    watch.observe(el);
    set(el.clientWidth);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * A string of flags between poles, one pole per step. A span is tight and blue when both ends work and
 * hangs loose and pink when something it depends on doesn't. `slack` (0 to 40) says how loose.
 */
export function Bunting({ poles, slack }: { poles: Pole[]; slack?: number[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const n = poles.length;
  const pad = Math.max(38, W / n / 2);
  const gap = (W - 2 * pad) / (n - 1 || 1);
  const x = (i: number) => (n === 1 ? W / 2 : pad + i * gap);
  const flags = Math.max(3, Math.round(gap / 25));
  return (
    <div className="set" ref={ref}>
      {W > 0 && <>
        <svg aria-hidden>
          {poles.map((_, i) => <path key={i} d={`M${x(i)} 136V26`} stroke={INK} strokeWidth="5" />)}
          {poles.slice(1).map((p, i) => {
            const pair = [poles[i].is, p.is];
            const tight = pair[0] === 'ok' && pair[1] === 'ok';
            const bad = pair.includes('bad');
            const sag = tight ? 9 : 9 + clamp(slack?.[i] ?? (bad ? 40 : 18), 0, 42) * 1.1;
            return <Span key={i} x={x(i)} gap={gap} count={flags} sag={sag} colour={tight ? '#27A8FF' : bad ? '#FF6FB1' : '#fff'} />;
          })}
        </svg>
        {poles.map((p, i) => (
          <div key={i}>
            <span aria-hidden style={{ position: 'absolute', left: x(i) - 14, top: 12, width: 28, height: 28 }} dangerouslySetInnerHTML={{ __html: mark(p.is) }} />
            <span className={`who pole ${gap < 84 ? 'tight' : ''}`} style={{ left: x(i), top: 149, maxWidth: gap || W }}>{p.name}</span>
          </div>
        ))}
      </>}
    </div>
  );
}

function Span({ x, gap, count, sag, colour }: { x: number; gap: number; count: number; sag: number; colour: string }) {
  const g = useRef<SVGGElement>(null);
  const spring = useRef<Spring>(undefined);
  useEffect(() => {
    const cord = g.current!.querySelector('.cord')!;
    const fl = [...g.current!.querySelectorAll('.fl')];
    const draw = (v: number) => {
      cord.setAttribute('d', `M0 0Q${gap / 2} ${2 * v} ${gap} 0`);
      fl.forEach((f, j) => {
        const t = (j + 1) / count;
        f.setAttribute('transform', `translate(${t * gap} ${4 * t * (1 - t) * v}) rotate(${Math.atan((4 * v * (1 - 2 * t)) / gap) * 57.3})`);
      });
    };
    const from = spring.current?.x ?? 9;
    spring.current?.hold();
    spring.current = new Spring(from, draw, 'string');
    spring.current.set(from);
    return () => spring.current?.hold();
  }, [gap, count]);
  useEffect(() => spring.current?.to(sag), [sag, gap, count]);
  return (
    <g ref={g} transform={`translate(${x} 26)`}>
      <path className="cord" fill="none" stroke={INK} strokeWidth="3.5" />
      {Array.from({ length: count - 1 }, (_, j) => <path key={j} className="fl" d="M-8 0H8L0 18z" fill={j % 2 ? '#fff' : colour} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />)}
    </g>
  );
}
