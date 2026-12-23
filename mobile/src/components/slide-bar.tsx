import { type ReactNode, useEffect, useState } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';
import { clamp, go, type Kind, rub } from '@/lib/spring';

type Props = {
  /** Where the block starts and how long it is, as parts of the whole track (0 to 1). */
  at: number; size: number; can: boolean; kind?: Kind; least?: number; style?: StyleProp<ViewStyle>; block: StyleProp<ViewStyle>;
  /** Called while sliding with the new start, and again when let go. */
  slide: (at: number) => void; drop?: (at: number) => void; tap?: () => void;
  label: string; say: string; nudge: (by: 1 | -1) => void; behind?: ReactNode; children: ReactNode;
};
/** A block you slide along a track. Used for jobs on the plan and for bookings. */
export function SlideBar({ at, size, can, kind = 'move', least = 14, style, block, slide, drop, tap, label, say, nudge, behind, children }: Props) {
  const [W, setW] = useState(0);
  const w = Math.max(least, size * W);
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const held = useSharedValue(false);
  const [placed, place] = useState(false);
  useEffect(() => {
    if (!W || held.value) return;
    if (placed) x.value = go(at * W, kind);
    else { x.value = at * W; place(true); }
  }, [at, W, kind, placed, x, held]);
  const pan = Gesture.Pan().enabled(can).activeOffsetX([-8, 8]).failOffsetY([-12, 12])
    .onStart(() => { from.value = x.value; held.value = true; })
    .onUpdate((e) => {
      const hi = W - w;
      const to = from.value + e.translationX;
      x.value = to < 0 ? rub(to, 60) : to > hi ? hi + rub(to - hi, 60) : to;
      runOnJS(slide)(clamp(to, 0, hi) / W);
    })
    .onFinalize((_, ok) => { if (!held.value) return; held.value = false; if (ok) runOnJS(drop ?? slide)(clamp(x.value, 0, W - w) / W); });
  const press = Gesture.Tap().onEnd(() => { if (tap) runOnJS(tap)(); });
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <View style={style} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {behind}
      {W > 0 && <GestureDetector gesture={Gesture.Race(pan, press)}>
        <Animated.View style={[{ position: 'absolute', left: 0, width: w }, block, move]} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: say }}
          accessibilityActions={can ? [{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }] : [{ name: 'activate' }]} onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'activate' ? tap?.() : nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1))}>{children}</Animated.View>
      </GestureDetector>}
    </View>
  );
}
