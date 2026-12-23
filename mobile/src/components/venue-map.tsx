import { INK, type Status, tokens, type Zone } from '@cleo/shared';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';
import { clamp } from '@/lib/spring';
import { fig, Mark } from './ui';

const c = tokens.color;
type Mapped = Zone & { mark: Status };
type Props = { zones: Mapped[]; chosen?: number; choose: (id: number) => void; edit: boolean; move: (id: number, x: number, y: number) => Promise<unknown> };
/** The venue from above. Positions are percentages, so it fits any screen. */
export function VenueMap({ zones, edit, ...rest }: Props) {
  const [size, setSize] = useState(0);
  return <View style={{ aspectRatio: 1, borderWidth: 4, borderColor: INK, borderRadius: 22, backgroundColor: c.sand, overflow: 'hidden' }} onLayout={(e) => setSize(e.nativeEvent.layout.width - 8)}>
    {size > 0 && zones.map((z) => <Spot key={z.id} z={z} edit={edit} size={size} {...rest} />)}</View>;
}
function Spot({ z, edit, size, chosen, choose, move }: Omit<Props, 'zones'> & { z: Mapped; size: number }) {
  const [held, setHeld] = useState<{ x: number; y: number } | null>(null);
  const near = (dx: number, dy: number) => ({ x: Math.round(clamp(z.x + (dx / size) * 100, 0, 100 - z.w)), y: Math.round(clamp(z.y + (dy / size) * 100, 0, 100 - z.h)) });
  const hold = (dx: number, dy: number) => setHeld(near(dx, dy));
  const drop = async (dx: number, dy: number) => { const p = near(dx, dy); if (p.x !== z.x || p.y !== z.y) await move(z.id, p.x, p.y); setHeld(null); };
  const pan = Gesture.Pan().enabled(edit).onUpdate((e) => runOnJS(hold)(e.translationX, e.translationY)).onEnd((e) => runOnJS(drop)(e.translationX, e.translationY));
  const { x, y } = held ?? z;
  const on = chosen === z.id;
  return <GestureDetector gesture={pan}>
    <View style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: `${z.w}%`, height: `${z.h}%`, minWidth: 76, minHeight: 46, zIndex: on ? 2 : 1 }}>
      {on && <View style={{ position: 'absolute', top: 4, left: 4, right: -4, bottom: -4, borderRadius: 16, backgroundColor: INK }} />}
      <Pressable style={{ flex: 1, borderWidth: 3.5, borderColor: INK, borderRadius: 16, backgroundColor: z.mark === 'bad' ? c.trouble : '#fff', paddingHorizontal: 6, paddingTop: 7, paddingBottom: 5, justifyContent: 'space-between' }} onPress={() => choose(z.id)} accessibilityRole="button" accessibilityState={{ selected: on }}>
        <Text style={{ fontFamily: fig(700), fontSize: 11.5, lineHeight: 13, color: INK }} numberOfLines={2}>{z.name}</Text>
        {z.crowd?.count != null && <View style={{ height: 7, borderWidth: 2, borderColor: INK, borderRadius: 9, backgroundColor: '#fff', overflow: 'hidden' }}><View style={{ height: '100%', width: `${Math.min(100, (z.crowd.count / z.crowd.capacity) * 100)}%`, backgroundColor: c.ready }} /></View>}
      </Pressable>
      <View pointerEvents="none" style={{ position: 'absolute', left: -8, top: -9 }}><Mark is={z.mark} /></View></View></GestureDetector>;
}
