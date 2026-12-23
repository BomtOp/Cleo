import { INK, type Status, tokens } from '@cleo/shared';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { clamp } from '@/lib/spring';
import { Rope } from './rope';
import { fig, Mark } from './ui';

export type Pole = { name: string; is: Status };
/**
 * A string of flags between poles, one pole per step. A span is tight and blue when both ends work and
 * hangs loose and pink when something it depends on doesn't. `slack` (0 to 40) says how loose.
 */
export function Bunting({ poles, slack }: { poles: Pole[]; slack?: number[] }) {
  const [W, setW] = useState(0);
  const n = poles.length;
  const pad = Math.max(38, W / n / 2);
  const gap = (W - 2 * pad) / (n - 1 || 1);
  const x = (i: number) => (n === 1 ? W / 2 : pad + i * gap);
  const count = Math.max(3, Math.round(gap / 25));
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {W > 0 && <>
        <Svg width={W} height={140} style={{ position: 'absolute' }}>
          {poles.map((_, i) => <Path key={i} d={`M${x(i)} 136V26`} stroke={INK} strokeWidth={5} />)}
          {poles.slice(1).map((p, i) => {
            const pair = [poles[i].is, p.is];
            const tight = pair[0] === 'ok' && pair[1] === 'ok';
            const bad = pair.includes('bad');
            const sag = tight ? 9 : 9 + clamp(slack?.[i] ?? (bad ? 40 : 18), 0, 42) * 1.1;
            return <Rope key={i} x={x(i)} y={26} gap={gap} count={count} sag={sag} colour={tight ? tokens.color.ready : bad ? tokens.color.trouble : '#fff'} />;
          })}
        </Svg>
        {poles.map((p, i) => <View key={i} style={{ position: 'absolute', left: x(i) - 14, top: 12 }}><Mark is={p.is} size={28} /></View>)}
        {poles.map((p, i) => <Text key={`n${i}`} numberOfLines={2} style={{ position: 'absolute', left: x(i) - (gap || W) / 2, width: gap || W, top: 146, paddingHorizontal: 3, textAlign: 'center', fontFamily: fig(700), color: INK, fontSize: gap < 84 ? 12 : 15, lineHeight: gap < 84 ? 14 : 17 }}>{p.name}</Text>)}
      </>}
    </View>
  );
}
