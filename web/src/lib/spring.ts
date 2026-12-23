/**
 * Springs and dragging for the parts of the quad that people push around. A spring always starts from
 * where the thing is and keeps its speed, so anything moving can be grabbed again half way.
 */
import { tokens } from '@cleo/shared';

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Past the edge, a drag moves less and less. */
export const rub = (over: number, d: number) => (over * d * 0.55) / (d + 0.55 * Math.abs(over));
/** Where a flick would come to rest. */
export const project = (v: number, d = 0.99) => ((v / 1000) * d) / (1 - d);

let calm = false;
export const isCalm = () => calm;
const live = new Set<Spring>();
let ticking = false;
let last = 0;

export class Spring {
  x: number;
  t: number;
  v = 0;
  private w: number;
  private z: number;
  constructor(x: number, public cb: (x: number) => void, kind: keyof typeof tokens.spring = 'move') {
    const { damping, response } = tokens.spring[kind];
    this.x = this.t = x;
    this.z = damping;
    this.w = (2 * Math.PI) / response;
  }
  to(t: number, v?: number) {
    this.t = t;
    if (v != null) this.v = v;
    if (calm) return this.set(t);
    live.add(this);
    if (!ticking) {
      ticking = true;
      last = performance.now();
      requestAnimationFrame(tick);
    }
  }
  set(x: number) {
    this.x = this.t = x;
    this.v = 0;
    live.delete(this);
    this.cb(x);
  }
  /** Stop here, for example because a finger just landed on it. */
  hold() {
    live.delete(this);
  }
  step(dt: number) {
    for (let i = 0; i < 4; i++) {
      this.v += (this.w * this.w * (this.t - this.x) - 2 * this.z * this.w * this.v) * dt;
      this.x += this.v * dt;
    }
    if (Math.abs(this.v) < 0.01 && Math.abs(this.t - this.x) < 0.002) {
      this.x = this.t;
      this.v = 0;
      live.delete(this);
    }
    this.cb(this.x);
  }
}

function tick(now: number) {
  const dt = Math.min(0.032, (now - last) / 1000) / 4;
  last = now;
  live.forEach((s) => s.step(dt));
  if (live.size) requestAnimationFrame(tick);
  else ticking = false;
}

export function setCalm(on: boolean) {
  calm = on;
  document.body.classList.toggle('still', on);
  if (on) live.forEach((s) => s.set(s.t));
}

type Drag = {
  /** Only follow sideways movement, so the page can still scroll. */
  sideways?: boolean;
  start: (e: PointerEvent) => boolean | void;
  move: (dx: number, dy: number, e: PointerEvent) => void;
  end: (vx: number, vy: number) => void;
  tap?: () => void;
};
/** One drag helper: exact tracking, 8px before it commits, and it hands its speed over at the end. */
export function drag(el: HTMLElement, { sideways, start, move, end, tap }: Drag): () => void {
  let stop = () => {};
  const down = (e: PointerEvent) => {
    if (e.button || start(e) === false) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let on = false;
    let trail = [[e.timeStamp, x0, y0]];
    const moved = (q: PointerEvent) => {
      if (q.pointerId !== e.pointerId) return;
      const dx = q.clientX - x0;
      const dy = q.clientY - y0;
      trail = [...trail.slice(-5), [q.timeStamp, q.clientX, q.clientY]];
      if (!on) {
        if (Math.hypot(dx, dy) < 8) return;
        if (sideways && Math.abs(dy) > Math.abs(dx)) return stop();
        on = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* the pointer already left */ }
      }
      move(dx, dy, q);
    };
    const up = (q: PointerEvent) => {
      if (q.pointerId !== e.pointerId) return;
      stop();
      const a = trail[0];
      const b = trail[trail.length - 1];
      const t = Math.max(0.016, (b[0] - a[0]) / 1000);
      if (on) end((b[1] - a[1]) / t, (b[2] - a[2]) / t);
      else if (q.type === 'pointerup') tap?.();
    };
    stop = () => {
      removeEventListener('pointermove', moved);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
    };
    addEventListener('pointermove', moved);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };
  el.addEventListener('pointerdown', down);
  return () => {
    stop();
    el.removeEventListener('pointerdown', down);
  };
}
