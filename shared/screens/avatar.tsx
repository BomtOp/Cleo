'use client';
import { type Chosen, type Look, lookFor, WARDROBE } from '@cleo/shared';
import { useState } from 'react';
import { Mirror, Swatches } from '@/components/fun';
import { Screen } from '@/components/screen';
import { Acts, Btn, Chips, H2, Oops, Panel, Small, Switch, TextBtn } from '@/components/ui';
import { api, useAct, useApi, useMe } from '@/lib/data';

/** Dress up the character that stands in for you everywhere in Cleo. */
export default function Avatar() {
  const me = useMe();
  const looks = useApi<Record<string, Look>>('/looks');
  return <Screen title="This is you" needs={[me, looks]}>{me.data && looks.data && <Dress id={me.data.id} own={!!looks.data[me.data.id]} start={looks.data[me.data.id] ?? lookFor(me.data.id)} />}</Screen>;
}

const any = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const full = (c: string) => (c === '#fff' ? '#FFFFFF' : c);
function Dress({ id, own, start }: { id: number; own: boolean; start: Look }) {
  const [f, setF] = useState<Chosen>({ skin: start.skin, hair: start.hair, hc: start.hc, top: full(start.top), legs: start.legs, glasses: !!start.glasses, extra: start.extra ?? '' });
  const { act, error, busy } = useAct();
  const set = (x: Partial<Chosen>) => setF({ ...f, ...x });
  const name = (list: [string, string][], k: string) => list.find(([x]) => x === k)?.[1] ?? '';
  const key = (list: [string, string][], t: string) => list.find(([, x]) => x === t)![0];
  const shuffle = () => set({ skin: any(WARDROBE.skin), hair: any(WARDROBE.hair)[0], hc: any(WARDROBE.hc), top: any(WARDROBE.top), legs: any(WARDROBE.legs), glasses: Math.random() < 0.3, extra: any(WARDROBE.extra)[0] });
  return <>
    <Panel side><Mirror look={f} />
      <Oops>{error}</Oops><Acts><Btn small onClick={shuffle}>Surprise me</Btn><Btn go busy={busy} onClick={() => act(() => api.put('/me/look', f), 'Looking good')}>Save my look</Btn></Acts>
      <Small>The people you work with see this on the quad, in the chat and in your squad.</Small>
      {own && <TextBtn onClick={() => act(() => api.del('/me/look')).then((r) => { if (r) { const x = lookFor(id); setF({ skin: x.skin, hair: x.hair, hc: x.hc, top: full(x.top), legs: x.legs, glasses: !!x.glasses, extra: x.extra ?? '' }); } })}>Go back to the one Cleo drew</TextBtn>}
    </Panel>
    <Panel title="Pick your look">
      <H2>Hair</H2><Chips list={WARDROBE.hair.map(([, t]) => t)} on={[name(WARDROBE.hair, f.hair)]} flip={(t) => set({ hair: key(WARDROBE.hair, t) })} /><Swatches label="Hair colour" list={WARDROBE.hc} on={f.hc} pick={(hc) => set({ hc })} />
      <H2>Skin</H2><Swatches label="Skin" list={WARDROBE.skin} on={f.skin} pick={(skin) => set({ skin })} />
      <H2>Top</H2><Swatches label="Top" list={WARDROBE.top} on={f.top} pick={(top) => set({ top })} />
      <H2>Bottoms</H2><Swatches label="Bottoms" list={WARDROBE.legs} on={f.legs} pick={(legs) => set({ legs })} />
      <H2>Extras</H2><Chips list={WARDROBE.extra.map(([, t]) => t)} on={[name(WARDROBE.extra, f.extra)]} flip={(t) => set({ extra: key(WARDROBE.extra, t) })} />
      <Switch on={f.glasses} set={(glasses) => set({ glasses })}>Glasses</Switch>
    </Panel>
  </>;
}
