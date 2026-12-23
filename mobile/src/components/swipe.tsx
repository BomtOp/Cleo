import { type ReactNode, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';
import { go, project } from '@/lib/spring';

/** Flick right for yes, left for no. If the answer doesn't go through, the card comes back. */
export function Swipe({ answer, children }: { answer: (yes: boolean) => Promise<unknown>; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const latest = useRef(answer);
  latest.current = answer;
  const say = (yes: boolean) => { latest.current(yes).then((r) => { if (r === undefined) x.value = go(0); }); };
  const pan = Gesture.Pan().activeOffsetX([-10, 10]).failOffsetY([-12, 12])
    .onStart(() => { from.value = x.value; })
    .onUpdate((e) => { x.value = from.value + e.translationX; })
    .onEnd((e) => {
      const to = x.value + project(e.velocityX);
      if (Math.abs(to) < width * 0.4) { x.value = go(0, 'move', e.velocityX); return; }
      x.value = go(Math.sign(to) * width, 'move', e.velocityX);
      runOnJS(say)(to > 0);
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { rotate: `${x.value / 60}deg` }] }));
  return <GestureDetector gesture={pan}><Animated.View style={style}>{children}</Animated.View></GestureDetector>;
}
