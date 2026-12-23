'use client';
import { type Status, time } from '@cleo/shared';
import { useEffect, useRef } from 'react';
import { Mark } from './ui';

type Line = { id: number; n: number; at: string; title: string; who: string; mark: Status };
/** Everything that happened, with the moment being replayed kept in view. */
export function LogList({ lines, current, go }: { lines: Line[]; current: number; go: (n: number) => void }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const li = list.current?.querySelector<HTMLElement>('[aria-current]');
    if (li) list.current!.scrollTop = li.offsetTop - list.current!.offsetTop - 80; // scrolls the list, never the page
  }, [current]);
  return <ul className="rows log" ref={list} style={{ marginTop: 14, maxHeight: 380, overflow: 'auto' }}>{lines.map((s) => (
    <li key={s.id} className={s.n > current ? 'later' : ''} aria-current={s.n === current || undefined}><button onClick={() => go(s.n)}><time>{time(s.at)}</time><span><b>{s.title}</b><small>{s.who}</small></span><span className="tag"><Mark is={s.mark} /></span></button></li>))}</ul>;
}
