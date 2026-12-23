/** A poster for every event that hasn't uploaded one: the club's colour, a burst, and something that fits the name. */
import { INK } from './figures';

export const COLOURS: Record<string, [string, string]> = {
  cyan: ['#27A8FF', '#8AD1FF'], pink: ['#FF6FB1', '#FFB3D6'], orange: ['#FF9330', '#FFC78E'], yellow: ['#FFD23F', '#FFE994'],
  purple: ['#8B5CF6', '#C3AAFF'], green: ['#2FB574', '#93E3BB'],
};
export const clubColour = (name: string) => COLOURS[name] ?? COLOURS.orange;

const DISC = '<circle cx="150" cy="150" r="78" fill="#fff"/>';
/** Each one is drawn around (150, 150). */
const PROPS: Record<string, string> = {
  robot: `<path d="M150 78V60" fill="none"/><circle cx="150" cy="54" r="8" fill="#FF6FB1"/><rect x="92" y="78" width="116" height="88" rx="22" fill="#fff"/><path d="M92 112H78v26h14M208 112h14v26h-14" fill="#FFE3A6"/><rect x="108" y="98" width="84" height="38" rx="14" fill="${INK}"/><circle cx="130" cy="117" r="8" fill="#27A8FF" stroke="none"/><circle cx="170" cy="117" r="8" fill="#27A8FF" stroke="none"/><path d="M128 150h44M140 150v0M150 146v8M162 146v8" fill="none" stroke-width="3.500"/><path d="M112 174h76l10 52H102z" fill="#FFE3A6"/><circle cx="150" cy="200" r="10" fill="#FF9330"/><path d="M100 184l-26 24M200 184l26-26" fill="none" stroke-width="9"/><circle cx="72" cy="212" r="9" fill="#fff"/><circle cx="229" cy="154" r="9" fill="#fff"/>`,
  mic: `<g transform="rotate(24 150 150)"><rect x="134" y="132" width="32" height="104" rx="12" fill="${INK}"/><path d="M126 118h48l-6 22h-36z" fill="#FFE3A6"/><circle cx="150" cy="88" r="38" fill="#fff"/><path d="M116 72q34 18 68 0M112 90q38 20 76 0M118 108q32 16 64 0M138 52q-10 36 0 72M162 52q10 36 0 72" fill="none" stroke-width="3"/></g><path d="M76 92q-16 26 0 52M58 78q-24 40 0 80M224 92q16 26 0 52M242 78q24 40 0 80" fill="none" stroke-width="6"/>`,
  peak: `<circle cx="150" cy="118" r="50" fill="#FFE3A6"/><path d="M150 52V36M98 70L86 58M202 70l12-12M80 118H62M220 118h18" fill="none" stroke-width="6"/><path d="M20 236l76-104 38 46 34-60 112 118z" fill="#fff"/><path d="M96 132l-22 30 14-4 10 12 14-16 6 4zM168 118l-22 38 18-6 12 12 14-14 10 2z" fill="#27A8FF"/><path d="M96 236q30-34 60-20t62-22" fill="none" stroke-dasharray="1 13" stroke-width="7"/><path d="M218 194v-34l24 9-24 9" fill="#FF6FB1"/>`,
  camera: `<path d="M112 98l12-22h52l12 22z" fill="#FFE3A6"/><rect x="66" y="98" width="168" height="110" rx="22" fill="#fff"/><circle cx="150" cy="152" r="42" fill="${INK}"/><circle cx="150" cy="152" r="28" fill="#27A8FF"/><circle cx="140" cy="142" r="8" fill="#fff" stroke="none"/><rect x="194" y="112" width="24" height="14" rx="5" fill="#FF6FB1"/><path d="M220 66l8-24M240 78l24-12M234 60l16-16" fill="none" stroke-width="6"/>`,
  talk: `<path d="M44 84h128a14 14 0 0114 14v52a14 14 0 01-14 14H98l-28 28v-28H44a14 14 0 01-14-14V98a14 14 0 0114-14z" fill="#fff"/><path d="M150 180h92a14 14 0 0014-14v-48a14 14 0 00-14-14h-46v50a24 24 0 01-24 24h-22zM196 180l28 26 2-26z" fill="#FFE3A6"/><path d="M62 112h86M62 134h56" fill="none" stroke-width="7"/><path d="M226 126v22M226 160v.1" fill="none" stroke-width="8"/>`,
  rocket: `<g transform="rotate(32 150 150)"><path d="M118 176l-26 40 30-8M182 176l26 40-30-8" fill="#FF6FB1"/><path d="M150 40q44 46 36 146h-72q-8-100 36-146z" fill="#fff"/><path d="M150 40q22 22 30 56h-60q8-34 30-56z" fill="#FF6FB1"/><circle cx="150" cy="124" r="17" fill="#27A8FF"/><path d="M132 190q-4 30 18 52 22-22 18-52z" fill="#FFD23F"/></g><path d="M52 92h28M66 78v28M230 214h24M242 202v24" fill="none" stroke-width="6"/>`,
  code: `<rect x="62" y="78" width="176" height="116" rx="16" fill="${INK}"/><rect x="76" y="92" width="148" height="88" rx="6" fill="#fff"/><path d="M40 200h220l-14 24H54z" fill="#FFE3A6"/><path d="M122 114l-24 22 24 22M178 114l24 22-24 22M162 106l-24 60" fill="none" stroke-width="8"/>`,
  note: `<path d="M112 196V84l98-22v108" fill="none" stroke-width="12"/><path d="M112 84l98-22v26l-98 22z" fill="${INK}"/><ellipse cx="90" cy="198" rx="27" ry="20" fill="#fff"/><ellipse cx="188" cy="174" rx="27" ry="20" fill="#fff"/><path d="M58 88q-14 14 0 30M244 118q16 14 0 32" fill="none" stroke-width="6"/>`,
  disco: `<path d="M150 74V22" fill="none"/><circle cx="150" cy="140" r="66" fill="#fff"/><path d="M88 118q62 24 124 0M84 142q66 26 132 0M92 170q58 22 116 0M108 90q42 16 84 0M150 74v132M124 80q-28 60 0 120M176 80q28 60 0 120" fill="none" stroke-width="3.500"/><path d="M50 70l10 14M40 150h18M240 66l-10 16M262 150h-20M70 226l12-14M230 226l-12-14" fill="none" stroke-width="6"/>`,
  star: `${DISC}<path d="M150 88l19 39 43 6-31 30 8 43-39-20-39 20 8-43-31-30 43-6z" fill="#FFD23F"/><path d="M52 74l12 12M248 74l-12 12M44 164h18M256 164h-18" fill="none" stroke-width="6"/>`,
};
const FITS: [RegExp, string][] = [
  [/robot|arena|bot\b|drone/i, 'robot'], [/open mic|comedy|stand-?up|sing|karaoke|poetry/i, 'mic'], [/trail|trek|hike|ridge|camp\b|sunrise|run\b/i, 'peak'],
  [/photo|film|camera|movie|media/i, 'camera'], [/debate|talk|panel|quiz|book|literary|speak/i, 'talk'], [/pitch|startup|founder|launch|space/i, 'rocket'],
  [/code|sprint|hack|tech|web|app|ai\b|data/i, 'code'], [/jam|music|band|concert|choir/i, 'note'], [/dance|showcase|party|night|fest/i, 'disco'],
];
export function posterArt(name: string, colour: string): string {
  const [main, light] = clubColour(colour);
  const prop = FITS.find(([r]) => r.test(name))?.[1] ?? 'star';
  const n = [...name].reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 7);
  const turn = n % 15;
  const rays = Array.from({ length: 12 }, (_, i) => { const p = (d: number) => { const a = ((i * 30 + turn + d) * Math.PI) / 180; return `${Math.round(150 + 420 * Math.cos(a))} ${Math.round(150 + 420 * Math.sin(a))}`; }; return `M150 150L${p(0)}L${p(15)}z`; }).join('');
  let dots = '';
  for (let y = 0; y < 9; y++) for (let x = 0; x < 19; x++) dots += `<circle cx="${x * 17 + (y % 2) * 8}" cy="${392 - y * 15}" r="${(6 - y * 0.62).toFixed(1)}"/>`;
  const bits = ['#fff', '#FFD23F', '#FF6FB1', '#27A8FF'].flatMap((c, i) => [0, 1, 2].map((k) => { const h = (n >>> (i * 3 + k)) + i * 71 + k * 113; return `<rect x="${12 + (h * 37) % 270}" y="${10 + (h * 53) % 250}" width="11" height="11" rx="2" fill="${c === main ? '#fff' : c}" transform="rotate(${(h * 29) % 90} ${18 + (h * 37) % 270} ${16 + (h * 53) % 250})" stroke-width="2.500"/>`; })).join('');
  return `<svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><path d="M0 0h300v400H0z" fill="${main}"/><path d="${rays}" fill="${light}"/><g fill="${INK}" opacity=".16">${dots}</g><g stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${bits}${PROPS[prop]}</g></svg>`;
}
