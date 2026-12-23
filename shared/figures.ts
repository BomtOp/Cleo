// Cleo's cast and status marks, drawn as SVG strings so the website and the phone app share them.
export type Look = { skin: string; hair: string; hc: string; top: string; legs: string; vest?: number; headset?: number; board?: number; glasses?: number };
export type Mood = 'happy' | 'flat' | 'oh' | 'sad';
export type Status = 'ok' | 'bad' | 'time';
export const INK='#1B1830';
/* ---- people ---- */
const CAP='M17 45C12 14 34 7 50 7S88 14 83 45C77 31 64 27 50 31 36 27 23 31 17 45z';
const HAIR: Record<string, [(c: string) => string, (c: string) => string]> = {
 puffs:[c=>`<g fill="${c}"><circle cx="17" cy="15" r="17"/><circle cx="83" cy="15" r="17"/></g>`,c=>`<path d="${CAP}" fill="${c}"/>`],
 bun:[c=>`<circle cx="50" cy="2" r="13" fill="${c}"/>`,c=>`<path d="${CAP}" fill="${c}"/>`],
 short:[()=>'',c=>`<path d="M16 46C8 14 30 4 54 5c24 0 37 16 30 41-3-10-8-15-16-18-14 7-32 6-42 0-5 4-8 10-10 18z" fill="${c}"/>`],
 bob:[c=>`<rect x="9" y="9" width="82" height="69" rx="30" fill="${c}"/>`,c=>`<path d="M18 41c0-24 16-32 32-32s32 8 32 32q-16-10-32-8-16-2-32 8z" fill="${c}"/>`],
 curls:[()=>'',c=>`<path d="M18 40c-9-3-9-15-1-18-3-11 9-18 17-13 5-10 21-11 27-2 10-5 22 2 20 13 10 4 9 17 1 20-6-9-13-9-18-7-6-6-14-5-18-1-10-5-20-3-28 8z" fill="${c}"/>`],
 scarf:[()=>'',c=>`<path fill-rule="evenodd" d="M50 3C16 3 8 32 12 57c2 20 16 31 38 31s36-11 38-31C92 32 84 3 50 3zM50 23c18 0 28 11 28 26S68 74 50 74 22 64 22 49s10-26 28-26z" fill="${c}"/>`]};
const MOUTH: Record<Mood, string> = {happy:'<path d="M43 60q7 9 14 0z" fill="#fff"/>',flat:'<path d="M44 63h12" fill="none"/>',oh:'<ellipse cx="50" cy="64" rx="4.500" ry="5.500" fill="#fff"/>',sad:'<path d="M43 65q7-6 14 0" fill="none"/>'};
function person(p: Look, mood: Mood = 'happy'): string {const [bk,fr]=HAIR[p.hair];
 const arm=(x: number, k: string)=>`<g class="arm ${k}" style="transform-origin:${x}px 82px"><rect x="${x-5}" y="78" width="10" height="25" rx="5" fill="${p.top}"/><circle cx="${x}" cy="104" r="5.500" fill="${p.skin}"/></g>`;
 const leg=(x: number, k: string)=>`<g class="leg ${k}" style="transform-origin:${x}px 104px"><rect x="${x-6}" y="101" width="12" height="20" rx="3" fill="${p.legs}"/><path d="M${x-8} 126c0-8 16-8 16 0z" fill="${INK}"/></g>`;
 return `<svg viewBox="0 0 100 130" aria-hidden="true"><g stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${leg(42,'lL')}${leg(58,'lR')}${arm(33,'aL')}${p.board?'':arm(67,'aR')}
 <path d="M37 74h26l6 32H31z" fill="${p.top}"/>${p.vest?`<path d="M37 74h8l2 32H31zM63 74h-8l-2 32h16z" fill="#FF9330"/><path d="M33 95h13M54 95h13" stroke="#fff" stroke-width="4"/>`:`<path d="M43 74l7 12 7-12" fill="none" stroke-width="2.4"/><rect x="46" y="86" width="8" height="10" rx="1.500" fill="#fff" stroke-width="2"/>`}
 ${bk(p.hc)}<circle cx="18" cy="50" r="6" fill="${p.skin}"/><circle cx="82" cy="50" r="6" fill="${p.skin}"/><rect x="18" y="12" width="64" height="63" rx="29" fill="${p.skin}"/>
 <g stroke="none"><circle cx="31" cy="60" r="5.500" fill="#FF6FB1" opacity=".75"/><circle cx="69" cy="60" r="5.500" fill="#FF6FB1" opacity=".75"/><g class="eyes" fill="${INK}"><ellipse cx="38" cy="50" rx="4.200" ry="6"/><ellipse cx="62" cy="50" rx="4.200" ry="6"/><circle cx="39.500" cy="47.500" r="1.700" fill="#fff"/><circle cx="63.500" cy="47.500" r="1.700" fill="#fff"/></g></g>
 ${mood==='sad'||mood==='oh'?'<path d="M32 41l9-3M68 41l-9-3" fill="none"/>':''}${MOUTH[mood]}${fr(p.hc)}${p.glasses?'<g fill="none" stroke-width="2.600"><circle cx="38" cy="50" r="10"/><circle cx="62" cy="50" r="10"/><path d="M48 50h4"/></g>':''}
 ${p.headset?`<path d="M14 46C10 2 90 2 86 46" fill="none" stroke-width="8"/><path d="M14 46C10 2 90 2 86 46" fill="none" stroke="#fff" stroke-width="3"/><rect x="8" y="42" width="13" height="19" rx="6" fill="#27A8FF"/><rect x="79" y="42" width="13" height="19" rx="6" fill="#27A8FF"/><path d="M15 61q2 11 20 10" fill="none"/><circle cx="37" cy="71" r="3" fill="${INK}"/>`:''}
 ${p.board?`<g class="arm aR" style="transform-origin:67px 82px"><g transform="rotate(8 74 96)"><rect x="60" y="80" width="25" height="30" rx="3" fill="#fff"/><path d="M65 90h15M65 97h15M65 104h9" stroke-width="2"/><rect x="67" y="77" width="11" height="6" rx="2" fill="${INK}"/></g><circle cx="67" cy="102" r="5.500" fill="${p.skin}"/></g>`:''}</g></svg>`}
const CLEO: Look = {skin:'#A9683F',hair:'puffs',hc:'#2B1B1B',top:'#fff',legs:'#3B3355',vest:1,headset:1,board:1};
const MEERA: Look = {skin:'#C98D62',hair:'bun',hc:'#231A16',top:'#27A8FF',legs:'#5C4A3A'};
const BAND: Look = {skin:'#F0C49A',hair:'bob',hc:'#4A2E1E',top:'#fff',legs:'#3B3355'};
const GATE: Look = {skin:'#8A5434',hair:'short',hc:'#231A16',top:'#fff',legs:'#5C4A3A'};
/* ---- status marks: shape first, colour second ---- */
const MARK: Record<Status, string> = {ok:'<circle cx="10" cy="10" r="8.500" fill="#27A8FF"/><path d="M6 10.300l2.800 2.800L14 7.500" fill="none"/>',bad:'<path d="M10 1.500l8.800 16H1.200z" fill="#FF6FB1"/><path d="M10 7.500v4.500M10 14.800v.1" fill="none"/>',time:'<circle cx="10" cy="10" r="8.500" fill="#fff"/><path d="M10 5.500V10l3 2" fill="none"/>'};
const mark=(k: Status)=>`<svg viewBox="0 0 20 20" stroke="${INK}" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MARK[k]}</svg>`;

function pixel(c: string): string {const M=[['..kkkkkk...','.kkkkkkkkk.','.kksssssk..','.ksksksss..','.kpsssps...','..sssss....','.kcccccck..','.scccccs...','..ccccc....'],['..bb.bb....','.bb...bb...','.kk...kk...'],['...bbb.....','...bbb.....','...kkk.....']];const C: Record<string, string> = {k:INK,s:'#C98D62',p:'#FF6FB1',c,b:'#3B3355'};
 const R=(rows: string[], y0: number)=>rows.map((r,y)=>[...r].map((q,x)=>C[q]?`<rect x="${x*3}" y="${(y+y0)*4}" width="3.100" height="4.100" fill="${C[q]}"/>`:'').join('')).join('');
 return [1,2].map(f=>`<svg class="f${f}" viewBox="0 0 33 48" aria-hidden="true">${R(M[0],0)}${R(M[f],9)}</svg>`).join('')}

/* ---- a face for every real person: the same id always gives the same look ---- */
const SKINS = ['#8A5434', '#A9683F', '#C98D62', '#E8B48C', '#F0C49A'];
const HAIRS = ['curls', 'bob', 'short', 'bun', 'scarf', 'puffs'];
const HAIR_COLOURS = ['#231A16', '#2B1B1B', '#4A2E1E'];
const TOPS = ['#27A8FF', '#fff', '#FF6FB1', '#3B3355'];
export function lookFor(id: number): Look {
  const n = id * 7 + 3;
  const hair = HAIRS[n % HAIRS.length];
  return {
    skin: SKINS[(id * 3) % SKINS.length], hair, hc: hair === 'scarf' ? ['#FF6FB1', '#27A8FF', '#FFE3A6'][id % 3] : HAIR_COLOURS[id % 3],
    top: TOPS[(id * 5 + 1) % TOPS.length], legs: id % 2 ? '#3B3355' : '#5C4A3A', glasses: id % 5 === 0 ? 1 : 0,
  };
}
export { person, mark, pixel, CLEO, MEERA, BAND, GATE };
