'use client';
import { type EventOut, type QuadView, wayfind } from '@cleo/shared';
import { type ReactNode, useEffect, useRef } from 'react';
import { QuadWorld } from './quad-world';
import { Bar, Dock } from './screen';

type Props = { view: QuadView; event?: EventOut; title: string; pick: (key: string) => void; home: () => void; says: ReactNode; children?: ReactNode };
/** The home screen's frame: the moving quad, what Cleo says about it, and the cards below. */
export function QuadFrame({ view, event, title, pick, home, says, children }: Props) {
  const box = useRef<HTMLElement>(null);
  const world = useRef<QuadWorld>(undefined);
  const on = useRef({ pick, home });
  on.current = { pick, home };
  useEffect(() => {
    world.current = new QuadWorld(box.current!, { pick: (k) => on.current.pick(k), home: () => on.current.home() });
    return () => world.current?.destroy();
  }, []);
  useEffect(() => { world.current?.show(view); }, [view]);
  // On a small phone the question can end up under the dock, so bring its button into view.
  const card = useRef<HTMLElement>(null);
  useEffect(() => { if (view.picked) card.current?.querySelector('.btn.go')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [view.picked]);
  return (
    <div className="home">
      <div className="wrap home-nav"><Bar way={wayfind(`/events/${event?.id ?? ''}`, { event })} /></div>
      <section ref={box} className="scene" aria-label="The quad" data-s="load">
        <div className="bar-over"><div className="wrap"><h1 aria-live="polite">{title}</h1></div></div>
      </section>
      <main className="wrap home-main">
        <section ref={card} className="panel cleo-says" aria-label="Cleo says"><svg className="tail" viewBox="0 0 34 24" aria-hidden><path d="M3 24L15 3l16 21" fill="#fff" stroke="#1B1830" strokeWidth="3.5" strokeLinejoin="round" /></svg>{says}</section>
        {children}
      </main>
      <Dock />
    </div>
  );
}
