/** Drawings for the quad, shared by both apps. Anything with class "c" takes the post's status colour. */
import { INK } from './figures';
import type { Art } from './quad';
import type { Resource } from './types';

export const X = [85, 340, 612, 880];
export const TOP = -200;
export const PERSON = 0.78; // how big people are on the quad
const ink = (s: string) => `<g stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${s}</g>`;
const canopy = (x: number, y: number, w: number, n: number) => {
  const s = w / n;
  const u = (w - 36) / n;
  return Array.from({ length: n }, (_, i) => `<path d="M${x + 18 + i * u} ${y}h${u}L${x + (i + 1) * s} ${y + 38}a${s / 2} 9 0 01${-s} 0z" ${i % 2 ? 'fill="#fff"' : 'class="c"'}/>`).join('');
};
/** Each kind of post: what's behind people, what's in front, and where someone stands. */
export const ART: Record<Art, { back: string; front?: string; at: [number, number] }> = {
  lights: { back: ink('<path d="M92 16V0M66 200V16h52v184M66 60l52 40M118 60L66 100M66 110l52 40M118 110l-52 40M66 160l52 40M118 160l-52 40" fill="none"/><rect x="54" y="28" width="30" height="22" rx="5" class="c"/><rect x="100" y="28" width="30" height="22" rx="5" class="c"/><path d="M130 30l12-6v30l-12-6z" fill="#fff"/>'), at: [158, 200] },
  desk: { back: ink(`<path d="M36 200V60M204 200V60" fill="none" stroke-width="7"/><path d="M120 26V0" fill="none"/>${canopy(22, 26, 196, 7)}`),
    front: ink(`<path d="M42 152h156v48H42z" fill="#fff"/><path d="M42 166h156"/><path d="M62 152l6-14h74l6 14z" fill="#FFE3A6"/><path d="M80 145h.1M92 145h.1M104 145h.1M116 145h.1M128 145h.1" stroke-width="5"/><rect x="164" y="118" width="30" height="34" rx="4" fill="${INK}"/><circle cx="179" cy="137" r="8" fill="#fff"/><circle cx="179" cy="125" r="2.5" fill="#fff"/>`), at: [120, 172] },
  stage: { back: ink('<path d="M120 16V0" fill="none"/><path d="M12 172V16h216v156" fill="#FFE3A6"/><path d="M12 16h216v26H12z" fill="#fff"/><path d="M12 42h34q4 70-20 130H12zM228 42h-34q-4 70 20 130h14z" class="c"/>'),
    front: ink(`<path d="M0 170h240v30H0z" fill="#fff"/><path d="M0 184h240" stroke-width="2.5"/><path d="M156 170v-62M156 108l-8-4" fill="none"/><circle cx="146" cy="102" r="6" fill="${INK}"/>`), at: [112, 172] },
  gate: { back: ink('<path d="M24 200V30h30v170zM186 200V30h30v170z" class="c"/><path d="M120 14V0" fill="none"/><path d="M12 14h216v34H12z" fill="#fff"/>'), at: [120, 200] },
  tent: { back: ink(`<path d="M36 200V60M204 200V60" fill="none" stroke-width="7"/><path d="M120 26V0" fill="none"/>${canopy(22, 26, 196, 5)}`),
    front: ink('<path d="M50 160h140v40H50z" fill="#fff"/><path d="M50 172h140"/><path d="M66 160v-16h34v16zM146 160l4-20h20l4 20z" fill="#FFE3A6"/>'), at: [120, 176] },
};
export const GHOST = ink('<g class="ghost"><path d="M92 158v-14c-18-6-24-22-20-38 4-14 14-20 28-20s24 6 28 20c4 16-2 32-20 38v14" fill="#fff" stroke-dasharray="8 7" transform="translate(20 0)"/><path d="M112 108c0-12 17-12 17 0 0 7-9 7-9 14M120 131v.1" fill="none" stroke-width="5"/></g>');

/** The buildings behind the quad: 2800 wide, 170 high. */
export const CITY = (() => {
  let far = '';
  for (let x = 0, i = 0; x < 2800; i++) {
    const w = 110 + ((i * 53) % 90);
    const h = 56 + ((i * 37) % 84);
    far += `<path d="M${x} 170v${-h}h${w}v${h}z"/>${i % 3 === 1 ? `<path d="M${x + w / 2 - 22} ${170 - h}l22-26 22 26z"/>` : ''}`;
    for (let a = 0; a < Math.floor((w - 20) / 30); a++) for (let b = 0; b < Math.floor(h / 36); b++) far += `<rect x="${x + 16 + a * 30}" y="${184 - h + b * 34}" width="13" height="15" rx="2" fill="#FFF4DA"/>`;
    x += w + 14 + (i % 4) * 18;
  }
  return far;
})();

/** A picture for each kind of room or kit, 72 by 72. */
export const kitArt = (r: Resource) => (r.kind === 'venue' ? '<path d="M6 30L36 8l30 22v34H6z" fill="#fff"/><path d="M28 64V44h16v20z" fill="#27A8FF"/>'
  : /project|screen/.test(r.category) ? '<path d="M8 26h56v30H8z" fill="#fff"/><circle cx="48" cy="41" r="10" fill="#27A8FF"/><path d="M16 36h14M16 44h14M16 56v8M56 56v8"/>'
  : /sound|speaker|audio|mic/.test(r.category) ? '<path d="M8 12h24v52H8zM40 12h24v52H40z" fill="#fff"/><circle cx="20" cy="46" r="8" fill="#27A8FF"/><circle cx="52" cy="46" r="8" fill="#27A8FF"/><circle cx="20" cy="26" r="4"/><circle cx="52" cy="26" r="4"/>'
  : /camera/.test(r.category) ? '<path d="M8 22h12l5-8h22l5 8h12v38H8z" fill="#fff"/><circle cx="36" cy="40" r="12" fill="#27A8FF"/>'
  : '<path d="M8 26h56v36H8zM26 26V14h20v12" fill="#fff"/><path d="M8 42h56M32 38h8v8h-8z" fill="#27A8FF"/>');
