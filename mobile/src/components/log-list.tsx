import { type Status, time } from '@cleo/shared';
import { type ComponentRef, useEffect, useRef } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Mark, s } from './ui';

type Line = { id: number; n: number; at: string; title: string; who: string; mark: Status };
/** Everything that happened, with the moment being replayed kept in view. */
export function LogList({ lines, current, go }: { lines: Line[]; current: number; go: (n: number) => void }) {
  const box = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef(new Map<number, number>());
  useEffect(() => { const t = setTimeout(() => box.current?.scrollTo({ y: Math.max(0, (tops.current.get(current) ?? 0) - 80), animated: false }), 30); return () => clearTimeout(t); }, [current, lines.length]);
  return <ScrollView ref={box} nestedScrollEnabled style={{ marginTop: 14, maxHeight: 380 }}>{lines.map((l, i) => (
    <Pressable key={l.id} onLayout={(e) => tops.current.set(l.n, e.nativeEvent.layout.y)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 9, opacity: l.n > current ? 0.6 : 1 }, i > 0 && s.rule]} onPress={() => go(l.n)} accessibilityRole="button" accessibilityState={{ selected: l.n === current }}>
      <Text style={[s.bold, { width: 44 }]}>{time(l.at)}</Text><View style={{ flex: 1 }}><Text style={[s.bold, l.n === current && s.link]}>{l.title}</Text><Text style={s.small}>{l.who}</Text></View><Mark is={l.mark} /></Pressable>))}</ScrollView>;
}
