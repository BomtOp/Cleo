'use client';
import { type ReactNode, useEffect, useRef } from 'react';
import { drag, isCalm, project, Spring } from '@/lib/spring';

/** Flick right for yes, left for no. If the answer doesn't go through, the card comes back. */
export function Swipe({ answer, children }: { answer: (yes: boolean) => Promise<unknown>; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const latest = useRef(answer);
  latest.current = answer;
  useEffect(() => {
    const el = card.current!;
    const spring = new Spring(0, (x) => { el.style.transform = `translateX(${x}px) rotate(${x / 60}deg)`; });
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
  return <div ref={card} style={{ touchAction: 'pan-y', cursor: 'grab' }}>{children}</div>;
}
