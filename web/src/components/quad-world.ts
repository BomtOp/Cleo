/**
 * Draws the quad: up to four posts joined by one string of bunting, Cleo, and the people who are free.
 * React decides what to show; this class only draws it and reports who was dropped into the empty post.
 * It works on the DOM directly because it moves things on every frame.
 */
import { type Art, type Choice, CLEO, first, INK, lookFor, mark, type Mood, person, pixel, type Post, type Status } from '@cleo/shared';
import { clamp, drag, isCalm, project, rub, Spring } from '@/lib/spring';

export type View = {
  state: 'load' | 'empty' | 'error' | 'trouble' | 'ask' | 'waiting' | 'set';
  posts: Post[]; gap: number | null; choices: Choice[]; picked: string | null; asked?: { id: number; name: string };
};
type Handlers = { pick: (key: string) => void; home: () => void };

const X = [85, 340, 612, 880];
const TOP = -200;
const PERSON = 0.78; // how big people are on the quad
const LOOSE = 74;
const ink = (s: string) => `<g stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${s}</g>`;
const canopy = (x: number, y: number, w: number, n: number) => {
  const s = w / n;
  const u = (w - 36) / n;
  return Array.from({ length: n }, (_, i) => `<path d="M${x + 18 + i * u} ${y}h${u}L${x + (i + 1) * s} ${y + 38}a${s / 2} 9 0 01${-s} 0z" ${i % 2 ? 'fill="#fff"' : 'class="c"'}/>`).join('');
};
/** Each kind of post: what's behind people, what's in front, and where someone stands. */
const ART: Record<Art, { back: string; front?: string; at: [number, number] }> = {
  lights: { back: ink('<path d="M92 16V0M66 200V16h52v184M66 60l52 40M118 60L66 100M66 110l52 40M118 110l-52 40M66 160l52 40M118 160l-52 40" fill="none"/><rect x="54" y="28" width="30" height="22" rx="5" class="c"/><rect x="100" y="28" width="30" height="22" rx="5" class="c"/><path d="M130 30l12-6v30l-12-6z" fill="#fff"/>'), at: [158, 200] },
  desk: { back: ink(`<path d="M36 200V60M204 200V60" fill="none" stroke-width="7"/><path d="M120 26V0" fill="none"/>${canopy(22, 26, 196, 7)}`),
    front: ink(`<path d="M42 152h156v48H42z" fill="#fff"/><path d="M42 166h156"/><path d="M62 152l6-14h74l6 14z" fill="#FFE3A6"/><path d="M80 145h.1M92 145h.1M104 145h.1M116 145h.1M128 145h.1" stroke-width="5"/><rect x="164" y="118" width="30" height="34" rx="4" fill="${INK}"/><circle cx="179" cy="137" r="8" fill="#fff"/><circle cx="179" cy="125" r="2.5" fill="#fff"/>`), at: [120, 172] },
  stage: { back: ink('<path d="M120 16V0" fill="none"/><path d="M12 172V16h216v156" fill="#FFE3A6"/><path d="M12 16h216v26H12z" fill="#fff"/><path d="M12 42h34q4 70-20 130H12zM228 42h-34q-4 70 20 130h14z" class="c"/>'),
    front: ink(`<path d="M0 170h240v30H0z" fill="#fff"/><path d="M0 184h240" stroke-width="2.5"/><path d="M156 170v-62M156 108l-8-4" fill="none"/><circle cx="146" cy="102" r="6" fill="${INK}"/>`), at: [112, 172] },
  gate: { back: ink('<path d="M24 200V30h30v170zM186 200V30h30v170z" class="c"/><path d="M120 14V0" fill="none"/><path d="M12 14h216v34H12z" fill="#fff"/>'), at: [120, 200] },
  tent: { back: ink(`<path d="M36 200V60M204 200V60" fill="none" stroke-width="7"/><path d="M120 26V0" fill="none"/>${canopy(22, 26, 196, 5)}`),
    front: ink('<path d="M50 160h140v40H50z" fill="#fff"/><path d="M50 172h140"/><path d="M66 160v-16h34v16zM146 160l4-20h20l4 20z" fill="#FFE3A6"/>'), at: [120, 176] },
};
const GHOST = ink('<g class="ghost"><path d="M92 158v-14c-18-6-24-22-20-38 4-14 14-20 28-20s24 6 28 20c4 16-2 32-20 38v14" fill="#fff" stroke-dasharray="8 7" transform="translate(20 0)"/><path d="M112 108c0-12 17-12 17 0 0 7-9 7-9 14M120 131v.1" fill="none" stroke-width="5"/></g>');

type Free = { c: Choice; i: number; el: HTMLButtonElement; tag: HTMLDivElement; seated: boolean; X: Spring; Y: Spring; R: Spring; Z: Spring; told: boolean; timer?: ReturnType<typeof setTimeout> };

export class QuadWorld {
  private W = 0;
  private H = 0;
  private S = 1; // how much the quad is scaled
  private F = 0.82; // how big people are in front of it
  private G = 325; // where the ground starts
  private v: View = { state: 'load', posts: [], gap: null, choices: [], picked: null };
  private world: HTMLDivElement;
  private front: HTMLDivElement;
  private spans: { spring: Spring; flags: SVGPathElement[]; timers: ReturnType<typeof setTimeout>[] }[] = [];
  private free: Free[] = [];
  private held: Free | null = null;
  private cam: Spring;
  private ghostSize: Spring;
  private built = '';
  private benched = '';
  private off: (() => void)[] = [];
  private sayTimer?: ReturnType<typeof setTimeout>;

  constructor(private root: HTMLElement, private on: Handlers) {
    root.insertAdjacentHTML('beforeend', `<div class="dots"></div><div class="ground"></div><div class="world"></div><div class="w-thread"></div><div class="px mv w-lead">${pixel('#FF9330')}</div>
      <div class="front-layer"><div class="per cleo" style="pointer-events:none"></div><div class="bench-title">Free right now</div></div><div class="say" role="status"></div><div class="burst" aria-hidden="true"></div>`);
    this.world = this.q('.world');
    this.front = this.q('.front-layer');
    this.cam = new Spring(430, (x) => { this.world.style.transform = `translate(${this.W / 2 - x * this.S}px,${this.G}px) scale(${this.S})`; }, 'slide');
    this.ghostSize = new Spring(1, (z) => { const g = this.root.querySelector<SVGElement>('.ghost'); if (g) g.style.transform = `scale(${z})`; }, 'pop');
    let from = 0;
    this.off.push(drag(root, {
      sideways: true,
      start: (e) => {
        const [a, b] = this.camRange();
        if ((e.target as Element).closest('.cand,.bar-over') || ['load', 'empty'].includes(this.v.state) || a === b) return false;
        from = this.cam.x;
        this.cam.hold();
      },
      move: (dx) => {
        this.say();
        const [a, b] = this.camRange();
        let x = from - dx / this.S;
        if (x < a) x = a + rub(x - a, 160);
        if (x > b) x = b + rub(x - b, 160);
        this.cam.set(x);
      },
      end: (vx) => { const [a, b] = this.camRange(); this.cam.to(clamp(this.cam.x - project(vx) / this.S, a, b), -vx / this.S); },
    }));
    const click = (e: Event) => {
      const sign = (e.target as Element).closest<HTMLElement>('.sign');
      if (!sign || this.v.state === 'error') return;
      const i = Number(sign.dataset.i);
      const x = clamp(X[i], ...this.camRange());
      this.cam.to(x);
      this.say((X[i] - x) * this.S + this.W / 2, this.sy(-118), this.v.posts[i].tip, 3500);
    };
    this.world.addEventListener('click', click);
    let w = 0;
    const watch = new ResizeObserver(() => { if (root.clientWidth !== w) { w = root.clientWidth; this.layout(); } });
    watch.observe(root);
    this.off.push(() => watch.disconnect());
    this.layout();
  }

  destroy() {
    this.off.forEach((f) => f());
    this.spans.forEach((s) => { s.spring.hold(); s.timers.forEach(clearTimeout); });
    this.free.forEach((p) => [p.X, p.Y, p.R, p.Z].forEach((s) => s.hold()));
    this.cam.hold();
    clearTimeout(this.sayTimer);
    this.root.querySelectorAll(':scope > :not(.bar-over)').forEach((e) => e.remove());
  }

  show(v: View) {
    const was = this.v;
    this.v = v;
    this.root.dataset.s = v.state;
    const shape = v.posts.map((p) => p.key + p.art).join('|');
    if (shape !== this.built) {
      this.built = shape;
      this.free.forEach((p) => p.seated && this.lift(p));
      this.build();
    }
    this.drawPosts();
    const people = v.choices.filter((c) => c.person);
    const bench = people.map((c) => c.key).join('|');
    if (bench !== this.benched) {
      this.benched = bench;
      this.makeBench(people);
    } else this.free.forEach((p, i) => { p.c = people[i]; });
    const picked = this.free.find((p) => p.c.key === v.picked);
    this.free.forEach((p) => p !== picked && p.seated && this.goHome(p));
    if (picked && !picked.seated) this.sit(picked);
    const fixed = v.state === 'set' && ['waiting', 'trouble', 'ask'].includes(was.state) && was.posts.length > 0;
    this.pull(fixed);
    this.mood(v.state, v.state === 'set' && fixed);
    if (fixed) this.burst();
    if (v.state === 'load' && was.state !== 'load') this.walk();
    if (v.state === 'load') this.walk();
  }

  /* ---- where things are ---- */
  private q<T extends HTMLElement>(s: string) { return this.root.querySelector<T>(s)!; }
  private camRange(): [number, number] {
    const last = X[Math.max(0, this.v.posts.length - 1)] ?? 880;
    const half = this.W / 2 / this.S;
    const mid = (X[0] + last) / 2;
    return half * 2 >= last - X[0] + 240 ? [mid, mid] : [half - 60, last + 150 - half];
  }
  private wx = (x: number) => (x - this.W / 2) / this.S + this.cam.x;
  private wy = (y: number) => (y - this.G) / this.S;
  private sx = (x: number) => (x - this.cam.x) * this.S + this.W / 2;
  private sy = (y: number) => y * this.S + this.G;
  private seat(): [number, number] {
    const art = ART[this.v.posts[this.v.gap ?? 0]?.art ?? 'desk'];
    return [art.at[0], art.at[1] - 106 * PERSON];
  }
  private bench(i: number): [number, number] {
    const y = this.H - 34 - 106 * this.F;
    if (this.W >= 1000) return [this.W / 2 - 295 + i * 120, y];
    return [this.W < 380 ? this.W - 204 + i * 78 : this.W - 226 + i * 86, y];
  }
  private focus() { return clamp(this.v.gap != null ? X[this.v.gap] + 90 : 430, ...this.camRange()); }

  private layout() {
    this.W = this.root.clientWidth;
    this.H = this.root.clientHeight;
    const big = this.W >= 1000;
    this.S = big ? Math.min(1.24, this.W / 1060) : 1;
    this.F = big ? 0.95 : 0.82;
    this.G = big ? 440 : 325;
    this.root.style.setProperty('--gy', `${this.G}px`);
    this.cam.set(this.focus());
    const [cx, cy] = big ? [this.W / 2 - 506, this.H - 10 - 106 * this.F] : [this.W < 380 ? 58 : 64, this.H - 10 - 106 * this.F * 1.06];
    this.q('.cleo').style.transform = `translate(${cx}px,${cy}px) scale(${this.F * (big ? 1 : 1.06)})`;
    this.placeBench();
  }

  private placeBench() {
    this.free.forEach((p) => {
      const [x, y] = this.bench(p.i);
      if (!p.seated && this.held !== p) { p.X.set(x); p.Y.set(y); p.Z.set(this.F); }
      p.tag.style.transform = `translate(${x}px,${this.H - 25}px)`;
    });
    const t = this.q('.bench-title');
    const [x, y] = this.bench(Math.max(0, this.free.length - 1));
    t.style.transform = `translate(${x + 72}px,${y + 34}px)`;
    t.hidden = this.W < 1000 || !this.free.length;
  }

  /* ---- the posts and the string ---- */
  private build() {
    let far = '';
    for (let x = 0, i = 0; x < 2800; i++) {
      const w = 110 + ((i * 53) % 90);
      const h = 56 + ((i * 37) % 84);
      far += `<path d="M${x} 170v${-h}h${w}v${h}z"/>${i % 3 === 1 ? `<path d="M${x + w / 2 - 22} ${170 - h}l22-26 22 26z"/>` : ''}`;
      for (let a = 0; a < Math.floor((w - 20) / 30); a++) for (let b = 0; b < Math.floor(h / 36); b++) far += `<rect x="${x + 16 + a * 30}" y="${184 - h + b * 34}" width="13" height="15" rx="2" fill="#FFF4DA"/>`;
      x += w + 14 + (i % 4) * 18;
    }
    this.spans.forEach((s) => { s.spring.hold(); s.timers.forEach(clearTimeout); });
    this.spans = [];
    this.world.innerHTML = `<svg class="far" fill="#FFE3A6" aria-hidden="true">${far}</svg>
      <svg class="plot" viewBox="0 0 240 150" fill="none" stroke="${INK}" stroke-width="3.5" stroke-dasharray="10 9" stroke-linejoin="round" aria-hidden="true"><path d="M22 58L48 12h144l26 46zM34 58v90M206 58v90"/></svg>`
      + this.v.posts.map((p, i) => `<div class="st" data-i="${i}" style="left:${X[i]}px;--c:#fff"><svg aria-hidden="true">${ART[p.art].back}<g class="hole"></g></svg><div class="slot"></div>${ART[p.art].front ? `<svg class="front" aria-hidden="true">${ART[p.art].front}</svg>` : ''}<button class="sign" data-i="${i}"><span><i></i><b></b></span></button></div>`).join('')
      + (this.v.posts.length === 4 ? [0, 1, 2].map((i) => `<div class="px guest mv" style="left:${960 + i * 8}px;top:-46px;animation-delay:${-i * 5.3}s" aria-hidden="true">${pixel(['#FF6FB1', '#27A8FF', '#fff'][i])}</div>`).join('') : '');
    this.v.posts.forEach((p, i) => { this.world.querySelectorAll('.sign b')[i].textContent = p.name; }); // names are typed by people, so never as HTML
    this.v.posts.slice(1).forEach((_, i) => {
      const a = X[i];
      const d = X[i + 1] - a;
      const n = Math.round(d / 27);
      this.world.insertAdjacentHTML('beforeend', `<svg class="rope" style="left:${a}px;top:${TOP}px;width:${d}px" aria-hidden="true"><path class="cord" d="M0 0Q${d / 2} 100 ${d} 0" fill="none" stroke="${INK}" stroke-width="3.5" vector-effect="non-scaling-stroke"/>${'<path class="fl" d="M-9 0h18L0 20z" fill="#fff" stroke="#1B1830" stroke-width="2.5" stroke-linejoin="round"/>'.repeat(n - 1)}</svg>`);
      const el = this.world.lastElementChild!;
      const flags = [...el.querySelectorAll<SVGPathElement>('.fl')];
      const cord = el.querySelector('.cord')!;
      const spring = new Spring(12, (v) => {
        cord.setAttribute('transform', `scale(1 ${v / 50})`);
        flags.forEach((f, j) => { const t = (j + 1) / n; f.setAttribute('transform', `translate(${t * d} ${4 * t * (1 - t) * v}) rotate(${Math.atan((4 * v * (1 - 2 * t)) / d) * 57.3})`); });
      }, 'string');
      spring.set(12);
      this.spans.push({ spring, flags, timers: [] });
    });
    this.cam.set(this.focus());
  }

  private drawPosts() {
    const { posts, gap, state, picked, asked } = this.v;
    const words: Record<Status, string> = { ok: 'ready', bad: 'needs someone', time: 'waiting' };
    posts.forEach((p, i) => {
      const el = this.world.querySelector<HTMLElement>(`.st[data-i="${i}"]`)!;
      el.style.setProperty('--c', { ok: '#27A8FF', bad: '#FF6FB1', time: '#fff' }[p.status]);
      el.querySelector('.sign i')!.innerHTML = mark(p.status);
      el.querySelector('.sign')!.setAttribute('aria-label', `${p.name}: ${words[p.status]}. ${p.tip}`);
      const [x, y] = ART[p.art].at;
      const empty = i === gap && !p.people.length && !picked && !asked && ['trouble', 'waiting'].includes(state);
      const hole = el.querySelector('.hole')!;
      hole.setAttribute('transform', `translate(${x - 120} ${y - 172})`);
      hole.innerHTML = empty ? GHOST : '';
      el.querySelectorAll('.crew').forEach((c) => c.remove());
      const there = i === gap && asked ? [asked] : p.people.slice(0, 2);
      there.forEach((who, k) => el.querySelector('.slot')!.insertAdjacentHTML('beforebegin', `<div class="per crew ${state === 'set' && p.art === 'stage' ? 'cheer' : ''}" style="pointer-events:none;${i === gap && asked ? 'opacity:.5;' : ''}transform:translate(${x + (k ? 46 : there.length > 1 ? -20 : 0)}px,${y - 106 * PERSON}px) scale(${PERSON})">${person(lookFor(who.id), p.status === 'ok' ? 'happy' : 'flat')}</div>`));
    });
  }

  private pull(wave: boolean) {
    const { posts, picked, state } = this.v;
    this.spans.forEach((s, i) => {
      const pair = [posts[i].status, posts[i + 1].status];
      const tight = pair.every((x) => x === 'ok');
      const loose = pair.includes('bad') || (this.v.gap != null && i >= this.v.gap);
      s.spring.to(tight ? 12 : loose ? (picked || state === 'waiting' ? 40 : LOOSE) : 26);
      s.timers.forEach(clearTimeout);
      s.timers = [];
      s.flags.forEach((f, j) => {
        const colour = tight && !(j % 2) ? '#27A8FF' : '#fff';
        if (wave && !isCalm()) s.timers.push(setTimeout(() => f.setAttribute('fill', colour), i * 260 + j * 28));
        else f.setAttribute('fill', colour);
      });
    });
  }

  private mood(state: View['state'], fixed: boolean) {
    const [m, c]: [Mood, string] = state === 'trouble' ? ['sad', ''] : state === 'error' ? ['flat', ''] : state === 'empty' ? ['happy', 'wave'] : fixed ? ['happy', 'cheer'] : ['happy', ''];
    const el = this.q('.cleo');
    el.className = `per cleo ${c}`;
    el.innerHTML = person({ ...CLEO, board: c ? 0 : 1 }, m);
  }

  /* ---- people you can pick up ---- */
  private makeBench(choices: Choice[]) {
    this.free.forEach((p) => { [p.X, p.Y, p.R, p.Z].forEach((s) => s.hold()); p.el.remove(); p.tag.remove(); });
    this.held = null;
    this.free = choices.slice(0, 3).map((c, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'per cand';
      const who = c.person!;
      el.setAttribute('aria-label', c.fit === 'no' ? `${who.name} can't: ${c.hint}` : `Send ${who.name}. ${c.hint}`);
      el.innerHTML = person(lookFor(who.id));
      const tag = document.createElement('div');
      tag.className = 'nm';
      const inner = document.createElement('div');
      inner.style.transform = 'translate(-50%,0)';
      inner.textContent = first(who.name);
      tag.append(inner);
      this.front.append(el, tag);
      const p = { c, i, el, tag, seated: false, told: false } as unknown as Free;
      const draw = () => { if (p.Z) el.style.transform = `translate(${p.X.x}px,${p.Y.x}px) rotate(${p.R.x}deg) scale(${p.Z.x})`; };
      p.X = new Spring(0, draw, 'drop');
      p.Y = new Spring(0, draw, 'drop');
      p.R = new Spring(0, draw, 'wobble');
      p.Z = new Spring(this.F, draw, 'drop');
      this.makeDraggable(p);
      return p;
    });
    this.placeBench();
  }

  private makeDraggable(p: Free) {
    let grab: [number, number] = [0, 0];
    let lastX = 0;
    const mood = (m: Mood) => { p.el.innerHTML = person(lookFor(p.c.person!.id), m); };
    drag(p.el, {
      start: () => ['trouble', 'ask'].includes(this.v.state),
      move: (dx, dy, e) => {
        const box = this.root.getBoundingClientRect();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        if (this.held !== p) {
          this.lift(p);
          this.held = p;
          if (this.v.picked) this.on.home();
          grab = [p.X.x - x + dx, p.Y.x - y + dy];
          lastX = x;
          p.el.classList.add('held');
          mood('oh');
          p.tag.style.opacity = '0';
          if (this.v.gap != null && Math.abs(this.cam.t - X[this.v.gap]) > this.W / 2 / this.S - 70) this.cam.to(this.focus());
          p.Z.to(this.F * 1.12);
          this.say();
        }
        p.X.set(x + grab[0]);
        p.Y.set(y + grab[1]);
        p.R.to(clamp((x - lastX) * 2.2, -32, 32));
        lastX = x;
        clearTimeout(p.timer);
        p.timer = setTimeout(() => this.held === p && p.R.to(0), 60);
        // The closer they get, the tighter the string pulls.
        const d = this.toGap(p.X.x, p.Y.x);
        const near = clamp(1 - (d - 40) / 240, 0, 1);
        if (p.c.fit !== 'no') this.spans.forEach((s, i) => { if (this.v.gap != null && i >= this.v.gap) s.spring.to(LOOSE - (LOOSE - 26) * near); });
        this.ghostSize.to(d < 120 ? 1.12 : 1);
        if (d < 150) { this.say(p.X.x, p.Y.x - 34, p.told ? undefined : p.c.hint, 0, p.told); p.told = true; } else if (p.told) { p.told = false; this.say(); }
      },
      end: (vx, vy) => {
        this.held = null;
        p.told = false;
        this.say();
        this.ghostSize.to(1);
        p.R.to(0);
        p.el.classList.remove('held');
        mood('happy');
        const lands = this.toGap(p.X.x + project(vx, 0.985), p.Y.x + project(vy, 0.985));
        if (this.toGap(p.X.x, p.Y.x) < 125 || lands < 100) { p.X.v = vx; p.Y.v = vy; this.offer(p); } else this.goHome(p, vx, vy);
      },
      tap: () => this.offer(p),
    });
    // detail is 0 for a key press or a screen reader, which never sends pointer events
    p.el.addEventListener('click', (e) => { if (e.detail === 0 && ['trouble', 'ask'].includes(this.v.state)) this.offer(p); });
  }
  private toGap(x: number, y: number) {
    const [, top] = this.seat();
    return this.v.gap == null ? 1e9 : Math.hypot(x - this.sx(X[this.v.gap]), y - this.sy(TOP + top + 30));
  }
  private offer(p: Free) {
    if (p.c.fit !== 'no') return this.on.pick(p.c.key);
    this.goHome(p, p.X.v, p.Y.v);
    p.el.firstElementChild!.classList.add('no');
    setTimeout(() => p.el.firstElementChild?.classList.remove('no'), 450);
    const [x, y] = this.bench(p.i);
    this.say(x, y - 32, `${first(p.c.person!.name)} can't: ${p.c.hint}`, 4000);
  }
  /** Moving someone between the bench and the quad keeps them exactly where they are on screen. */
  private lift(p: Free) {
    if (!p.seated || this.v.gap == null) { if (p.seated) { this.front.append(p.el); p.seated = false; } return; }
    const [x, y, z] = [this.sx(X[this.v.gap] - 120 + p.X.x), this.sy(p.Y.x + TOP), p.Z.x * this.S];
    this.front.append(p.el);
    p.seated = false;
    p.X.set(x); p.Y.set(y); p.Z.set(z);
    p.el.classList.remove('in');
  }
  private sit(p: Free) {
    if (this.v.gap == null) return;
    const [x, y, z] = [this.wx(p.X.x) - X[this.v.gap] + 120, this.wy(p.Y.x) - TOP, p.Z.x / this.S];
    const v = [p.X.v / this.S, p.Y.v / this.S];
    this.world.querySelector(`.st[data-i="${this.v.gap}"] .slot`)!.append(p.el);
    p.seated = true;
    p.X.set(x); p.Y.set(y); p.Z.set(z);
    const [sx, sy] = this.seat();
    p.X.to(sx, v[0]); p.Y.to(sy, v[1]); p.Z.to(PERSON); p.R.to(0);
    p.el.classList.add('in');
    p.tag.style.opacity = '0';
    this.cam.to(this.focus());
  }
  private goHome(p: Free, vx?: number, vy?: number) {
    this.lift(p);
    const [x, y] = this.bench(p.i);
    p.X.to(x, vx); p.Y.to(y, vy); p.Z.to(this.F); p.R.to(0);
    p.tag.style.opacity = '';
    this.pull(false);
  }

  /* ---- speech, burst, loading ---- */
  private say(x = 0, y = 0, text?: string, ms = 0, move = false) {
    const el = this.q('.say');
    if (move) { el.style.transform = `translate(${clamp(x, 124, this.W - 124)}px,${y}px)`; return; }
    clearTimeout(this.sayTimer);
    el.innerHTML = '';
    if (!text) return;
    el.append(Object.assign(document.createElement('div'), { textContent: text }));
    el.style.transform = `translate(${clamp(x, 124, this.W - 124)}px,${y}px)`;
    if (ms) this.sayTimer = setTimeout(() => { el.innerHTML = ''; }, ms);
  }
  private burst() {
    if (isCalm()) return;
    const el = this.q('.burst');
    el.style.transform = `translate(${this.sx(X[Math.min(1, this.v.posts.length - 1)])}px,${this.sy(-138)}px)`;
    const pts = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * 6.283; const r = i % 2 ? 0.72 : 1; return `${(95 + Math.cos(a) * 94 * r).toFixed(1)},${(80 + Math.sin(a) * 74 * r).toFixed(1)}`; }).join(' ');
    el.innerHTML = `<svg viewBox="0 0 190 160"><polygon points="${pts}" fill="#fff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><text x="95" y="93" text-anchor="middle" style="font-family:var(--font-loud)" font-size="37" fill="${INK}" transform="rotate(-5 95 80)">Back on!</text></svg>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `<i style="background:${['#FF9330', '#27A8FF', '#FF6FB1'][i % 3]}"></i>`).join('')}`;
    el.firstElementChild!.animate([{ transform: 'scale(.2) rotate(-14deg)', opacity: 1 }, { transform: 'scale(1.08) rotate(3deg)', offset: 0.16 }, { transform: 'none', offset: 0.26 }, { transform: 'none', opacity: 1, offset: 0.86 }, { transform: 'scale(.9)', opacity: 0 }], { duration: 1700, easing: 'ease-out' });
    el.querySelectorAll('i').forEach((b, i) => {
      const a = (i / 12) * 6.283;
      const r = 120 + (i % 3) * 22;
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r * 0.8];
      b.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${x}px,${y}px) rotate(200deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${x * 1.1}px,${y + 70}px) rotate(320deg)`, opacity: 0 }], { duration: 900, easing: 'cubic-bezier(.2,.7,.4,1)' });
    });
  }
  /** A pixel walker strings the line across the quad while things load. */
  private walk() {
    const l = this.q('.w-lead');
    const t = this.q('.w-thread');
    [...l.getAnimations(), ...t.getAnimations()].forEach((a) => a.id === 'walk' && a.cancel());
    if (isCalm()) { l.style.transform = `translateX(${this.W / 2}px)`; t.style.transform = 'scaleX(.5)'; return; }
    const o = { duration: 2600, iterations: Infinity, id: 'walk' };
    l.animate([{ transform: 'translateX(-34px)' }, { transform: `translateX(${this.W}px)` }], o);
    t.animate([{ transform: `scaleX(${-34 / this.W})` }, { transform: 'scaleX(1)' }], o);
  }
}
