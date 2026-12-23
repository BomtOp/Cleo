'use client';
import { type ReactNode, useEffect, useRef } from 'react';
import { drag, isCalm, project, Spring } from '@/lib/spring';

/** Flick right for yes, left for no. If the answer doesn't go through, the card comes back. `yes` and `no` are stamped on it as it moves. */
export function Swipe({ answer, yes, no, children }: { answer: (yes: boolean) => Promise<unknown>; yes?: string; no?: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLSpanElement>(null);
  const left = useRef<HTMLSpanElement>(null);
  const latest = useRef(answer);
  latest.current = answer;
  useEffect(() => {
    const el = card.current!;
    const spring = new Spring(0, (x) => {
      el.style.transform = `translateX(${x}px) rotate(${x / 60}deg)`;
      if (right.current) right.current.style.opacity = String(Math.min(1, Math.max(0, x / 90)));
      if (left.current) left.current.style.opacity = String(Math.min(1, Math.max(0, -x / 90)));
    });
    let from = 0;
    const stop = drag(el, {
      sideways: true, start: () => { from = spring.x; spring.hold(); },
      move: (dx) => spring.set(from + dx),
      end: (v) => {
        const to = project(v) + spring.x;
        if (Math.abs(to) < el.offsetWidth * 0.4) return spring.to(0, v);
        spring.to(Math.sign(to) * innerWidth, v);
        setTimeout(() => latest.current(to > 0).then((r) => r === undefined && spring.to(0)), isCalm() ? 0 : 240);
      },
    });
    return () => { stop(); spring.hold(); };
  }, []);
  return <div ref={card} className="swipe" style={{ touchAction: 'pan-y', cursor: 'grab' }}>{children}{yes && <span ref={right} className="stamped yes" aria-hidden>{yes}</span>}{no && <span ref={left} className="stamped no" aria-hidden>{no}</span>}</div>;
}
