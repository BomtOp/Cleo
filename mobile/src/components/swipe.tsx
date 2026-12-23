import { INK, tokens } from '@cleo/shared';
import { type ReactNode, useRef } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';
import { go, project } from '@/lib/spring';
import { LOUD } from './ui';

/** Flick right for yes, left for no. If the answer doesn't go through, the card comes back. `yes` and `no` are stamped on it as it moves. */
export function Swipe({ answer, yes, no, children }: { answer: (yes: boolean) => Promise<unknown>; yes?: string; no?: string; children: ReactNode }) {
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
  const right = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, x.value / 90)) }));
  const left = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, -x.value / 90)) }));
  return <GestureDetector gesture={pan}><Animated.View style={style}>{children}
    {!!yes && <Animated.View pointerEvents="none" style={[st.stamp, { left: 20, backgroundColor: tokens.color.ready, transform: [{ rotate: '-14deg' }] }, right]}><Text style={st.text}>{yes}</Text></Animated.View>}
    {!!no && <Animated.View pointerEvents="none" style={[st.stamp, { right: 20, backgroundColor: tokens.color.trouble, transform: [{ rotate: '12deg' }] }, left]}><Text style={st.text}>{no}</Text></Animated.View>}
  </Animated.View></GestureDetector>;
}

const st = StyleSheet.create({
  stamp: { position: 'absolute', top: 22, zIndex: 3, borderWidth: 4, borderColor: INK, borderRadius: 14, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 2 },
  text: { fontFamily: LOUD, fontSize: 36, lineHeight: 42, color: INK },
});
