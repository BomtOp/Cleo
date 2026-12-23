import { type CrewSpot, first, INK, lookFor, tokens } from '@cleo/shared';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { go } from '@/lib/spring';
import { fig, Figure } from './ui';

/** People jump between the working platform and the ground as time moves. */
export function CrewStage({ spots, choose, chosen }: { spots: CrewSpot[]; choose: (id: number) => void; chosen: number | null }) {
  const [W, setW] = useState(0);
  const most = Math.max(3, Math.floor(W / 62));
  const rows = { work: spots.filter((p) => p.where === 'work'), free: spots.filter((p) => p.where === 'free') };
  const hidden = Math.max(0, rows.work.length - most) + Math.max(0, rows.free.length - most);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={{ position: 'absolute', top: 140, height: 50, left: -400, right: -400, backgroundColor: tokens.color.sand, borderColor: INK, borderTopWidth: 4, borderBottomWidth: 4 }} />
      <Text style={{ position: 'absolute', left: 20, top: 8, fontFamily: fig(700), fontSize: 14, color: INK }}>On a job up here, free below{hidden > 0 && `. ${hidden} more don't fit`}</Text>
      {W > 0 && (['work', 'free'] as const).flatMap((k) => { const list = rows[k].slice(0, most); const gap = Math.min(118, (W - 16) / Math.max(1, list.length)); return list.map((p, i) => <Jumper key={p.id} p={p} x={W / 2 + (i - (list.length - 1) / 2) * gap} y={(k === 'work' ? 140 : 272) - 126 * 0.62} gap={gap} choose={choose} on={chosen === p.id} />); })}
    </View>
  );
}
function Jumper({ p, x, y, gap, choose, on }: { p: CrewSpot; x: number; y: number; gap: number; choose: (id: number) => void; on: boolean }) {
  const [tx, ty] = [useSharedValue(x), useSharedValue(y)];
  useEffect(() => { tx.value = go(x); if (ty.value !== y) ty.value = go(y, 'drop', -420); }, [x, y, tx, ty]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: 0.62 }] }));
  return <>
    <Animated.View style={[{ position: 'absolute', left: -50, top: 0, transformOrigin: '50% 0%' }, style]}><Pressable onPress={() => choose(p.id)} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.note ?? 'free'}`}><Figure look={lookFor(p.id)} arms={on ? 'wave' : 'down'} /></Pressable></Animated.View>
    <View pointerEvents="none" style={{ position: 'absolute', left: x - gap / 2, width: gap, top: p.where === 'work' ? 145 : 284 }}><Text style={{ textAlign: 'center', fontFamily: fig(700), fontSize: 14, lineHeight: 17, color: INK }} numberOfLines={1}>{first(p.name)}</Text>{!!p.note && <Text style={{ textAlign: 'center', fontFamily: fig(600), fontSize: 12, lineHeight: 15, color: INK }} numberOfLines={1}>{p.note}</Text>}</View>
  </>;
}
