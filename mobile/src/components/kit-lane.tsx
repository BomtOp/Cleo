import { INK, kitArt, type Resource, timeFull, tokens } from '@cleo/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { clamp } from '@/lib/spring';
import { SlideBar } from './slide-bar';
import { fig, s, Svg } from './ui';

const c = tokens.color;
/** Things standing on the ground. The chosen one is bigger. */
export const Shelf = ({ items, chosen, choose }: { items: Resource[]; chosen?: number; choose: (id: number) => void }) => (
  <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>{items.map((x) => (
    <Pressable key={x.id} style={{ flex: 1, alignItems: 'center', paddingTop: 66 }} onPress={() => choose(x.id)} accessibilityRole="button" accessibilityState={{ selected: x.id === chosen }}>
      <View style={{ transformOrigin: '50% 100%', transform: [{ scale: x.id === chosen ? 1.18 : 0.95 }] }}><Svg w={72} h={72} xml={`<svg viewBox="0 0 72 72" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">${kitArt(x)}</svg>`} /></View>
      <Text style={[{ fontFamily: fig(700), fontSize: 14, lineHeight: 16, color: INK, textAlign: 'center', marginTop: 8, paddingHorizontal: 3 }, x.id === chosen && s.link]} numberOfLines={2}>{x.name}</Text></Pressable>))}</View>
);

type Lane = { from: number; to: number; len: number; step: number; at: number; set: (t: number) => void; snap: (t: number) => number; bad: boolean; can: boolean; say: string; taken: { id: number; from: number; to: number; name: string }[] };
/** Slide your block along the day. Let go on someone else's booking and it hops to the nearest gap. */
export function LaneBar({ from, to, len, step, at, set, snap, bad, can, say, taken }: Lane) {
  const all = to - from;
  const pct = (t: number) => clamp(((t - from) / all) * 100, 0, 100);
  const near = (x: number) => clamp(from + Math.round((x * all) / step) * step, from, to - len);
  return <>
    <SlideBar at={(at - from) / all} size={len / all} can={can} kind="drop" least={44} label="Your booking start time" say={say} slide={(x) => set(near(x))} drop={(x) => set(snap(near(x)))} nudge={(by) => can && set(clamp(at + by * step, from, to - len))}
      style={{ height: 104, marginTop: 10, borderWidth: 2.5, borderColor: INK, borderRadius: 14, backgroundColor: c.paper, overflow: 'hidden' }} block={{ top: 34, bottom: 8, opacity: can ? 1 : 0 }}
      behind={taken.map((b) => <View key={b.id} style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct(b.from)}%`, width: `${pct(b.to) - pct(b.from)}%`, backgroundColor: c.sand, borderLeftWidth: 2.5, borderRightWidth: 2.5, borderColor: INK, padding: 7 }}><Text style={{ fontFamily: fig(700), fontSize: 13.5, lineHeight: 16, color: INK }} numberOfLines={1}>{b.name}</Text></View>)}>
      <View style={{ flex: 1, borderWidth: 3.5, borderColor: INK, borderRadius: 12, backgroundColor: bad ? c.trouble : c.ready, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: fig(800), fontSize: 15, color: INK }} numberOfLines={1}>New</Text></View>
    </SlideBar>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}><Text style={s.small}>{timeFull(new Date(from))}</Text><Text style={s.small}>{timeFull(new Date(to))}</Text></View>
  </>;
}
