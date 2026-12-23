'use client';
import { minutes, status, type Task, time, timeFull } from '@cleo/shared';
import { useEffect, useRef } from 'react';
import { clamp, drag, rub, Spring } from '@/lib/spring';
import { Tag } from './ui';

const ms = (t: string) => +new Date(t);
/** One job on the timeline. Slide it to try a different time. */
export function JobBar({ t, start, range, move, can, on, choose, set }: { t: Task; start: number; range: number; move: number; can: boolean; on: boolean; choose: () => void; set: (m: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const spring = useRef<Spring>(undefined);
  const held = useRef(false);
  const latest = useRef({ set, move, choose });
  latest.current = { set, move, choose };
  const base = (ms(t.starts_at) - start) / 6e4;
  const width = minutes(t.starts_at, t.ends_at);
  const canMove = can && ['draft', 'ready', 'assigned', 'accepted', 'blocked', 'reopened'].includes(t.status);
  const [s, w] = status('task', t.status);
  useEffect(() => {
    const el = bar.current!;
    const px = (m: number) => (m / range) * el.parentElement!.clientWidth;
    const sp = (spring.current = new Spring(px(base + latest.current.move), (x) => { el.style.transform = `translateX(${x}px)`; }, 'move'));
    sp.set(sp.x);
    const resize = () => sp.set(px(base + latest.current.move));
    addEventListener('resize', resize);
    let from = 0;
    const stop = canMove ? drag(el, {
      sideways: true,
      start: () => { from = sp.x; sp.hold(); },
      move: (dx) => {
        held.current = true;
        const full = el.parentElement!.clientWidth;
        const hi = full - el.offsetWidth;
        let x = from + dx;
        if (x < 0) x = rub(x, 60);
        if (x > hi) x = hi + rub(x - hi, 60);
        sp.set(x);
        latest.current.set(clamp(Math.round(((x / full) * range - base) / 5) * 5, -base, range));
      },
      end: (v) => { held.current = false; sp.to(px(base + latest.current.move), v); },
      tap: () => latest.current.choose(),
    }) : undefined;
    return () => { stop?.(); sp.hold(); removeEventListener('resize', resize); };
  }, [base, range, canMove]);
  useEffect(() => { if (!held.current) spring.current?.to(((base + move) / range) * bar.current!.parentElement!.clientWidth); }, [move, base, range]);
  const now = (Date.now() - start) / 6e4;
  const at = new Date(ms(t.starts_at) + move * 6e4);
  return (
    <div className="job">
      <div className="hd"><time>{time(at)}</time><span className="sub"><button onClick={choose} aria-expanded={on}><b style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>{t.title}</b></button>
        <small>{[t.team, t.people_needed ? `${t.people_yes} of ${t.people_needed} people` : 'Milestone'].filter(Boolean).join(', ')}</small></span>
        <span className="st"><Tag is={move ? (move > 0 ? 'bad' : 'ok') : s}>{move ? `${Math.abs(move)} min ${move > 0 ? 'later' : 'earlier'}` : w}</Tag></span></div>
      <div className="track">
        {!!move && <span className="was" style={{ left: `${(base / range) * 100}%`, width: `${(width / range) * 100}%` }} />}
        <div ref={bar} className="blk" style={{ width: `max(14px,${(width / range) * 100}%)` }} {...(canMove ? { tabIndex: 0, role: 'slider' } : { 'aria-disabled': true })} aria-label={`${t.title} start time`} aria-valuenow={move} aria-valuetext={timeFull(at)}
          onKeyDown={(e) => { const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]; if (d && canMove) { e.preventDefault(); set(Math.max(-base, move + d)); } }}><i className={move > 0 ? 'bad' : s === 'ok' ? 'ok' : s === 'bad' ? 'bad' : ''} /></div>
        {now > 0 && now < range && <span className="now" style={{ left: `${(now / range) * 100}%` }} title="Now" />}
      </div>
    </div>
  );
}

