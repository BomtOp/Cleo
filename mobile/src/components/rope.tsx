import { INK, tokens } from '@cleo/shared';
import { useEffect } from 'react';
import Animated, { type SharedValue, useAnimatedProps, useSharedValue } from 'react-native-reanimated';
import { G, Path } from 'react-native-svg';
import { go } from '@/lib/spring';

const APath = Animated.createAnimatedComponent(Path);

/** Every other flag along a hanging cord, as one path: each is a triangle turned to follow the curve. */
function flags(v: number, gap: number, count: number, odd: number, size: number) {
  'worklet';
  let d = '';
  for (let j = 0; j < count - 1; j++) {
    if (j % 2 !== odd) continue;
    const t = (j + 1) / count;
    const [x, y] = [t * gap, 4 * t * (1 - t) * v];
    const a = Math.atan((4 * v * (1 - 2 * t)) / gap);
    const [c, s] = [Math.cos(a) * size, Math.sin(a) * size];
    const drop = 2.2;
    d += `M${x - c} ${y - s}L${x + c} ${y + s}L${x - s * drop} ${y + c * drop}z`;
  }
  return d;
}

/**
 * One span of bunting. `sag` is how far it hangs; give a shared value to pull on it directly while
 * someone is being dragged, or a number to let it spring there.
 */
export function Rope({ x, y, gap, count, sag, colour, size = 8 }: { x: number; y: number; gap: number; count: number; sag: number | SharedValue<number>; colour: string; size?: number }) {
  const own = useSharedValue(12);
  const v = typeof sag === 'number' ? own : sag;
  useEffect(() => { if (typeof sag === 'number') own.value = go(sag, 'string'); }, [sag, own]);
  const cord = useAnimatedProps(() => ({ d: `M0 0Q${gap / 2} ${2 * v.value} ${gap} 0` }));
  const even = useAnimatedProps(() => ({ d: flags(v.value, gap, count, 0, size) }));
  const odd = useAnimatedProps(() => ({ d: flags(v.value, gap, count, 1, size) }));
  return (
    <G x={x} y={y}>
      <APath animatedProps={cord} fill="none" stroke={INK} strokeWidth={3.5} />
      <APath animatedProps={even} fill={colour} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <APath animatedProps={odd} fill={tokens.color.card} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
    </G>
  );
}
