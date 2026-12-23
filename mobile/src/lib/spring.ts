/** Springs for the phone app. The numbers come from the same tokens as the website's, so both feel alike. */
import { spring, tokens } from '@cleo/shared';
import { makeMutable, withSpring, withTiming } from 'react-native-reanimated';
import { store } from './store';

export type Kind = keyof typeof tokens.spring;
const KINDS = Object.fromEntries(Object.keys(tokens.spring).map((k) => [k, spring(k as Kind)])) as Record<Kind, ReturnType<typeof spring>>;
const calm = makeMutable(false);
let still = false;
export const isCalm = () => still;
export function setCalm(on: boolean) { still = on; calm.value = on; }
export const saveCalm = (on: boolean) => { setCalm(on); store.set('cleo.calm', on ? '1' : '0'); };

/** Head for `to` from wherever the thing is now. With "less movement" on, it goes straight there. */
export function go(to: number, kind: Kind = 'move', velocity = 0, done?: () => void) {
  'worklet';
  if (calm.value) return withTiming(to, { duration: 0 }, done);
  return withSpring(to, { ...KINDS[kind], velocity }, (finished) => { 'worklet'; if (finished) done?.(); });
}
export const clamp = (x: number, a: number, b: number) => { 'worklet'; return Math.min(b, Math.max(a, x)); };
/** Past the edge, a drag moves less and less. */
export const rub = (over: number, d: number) => { 'worklet'; return (over * d * 0.55) / (d + 0.55 * Math.abs(over)); };
/** Where a flick would come to rest. */
export const project = (v: number, d = 0.99) => { 'worklet'; return ((v / 1000) * d) / (1 - d); };
