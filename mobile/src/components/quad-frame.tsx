import { ART, type Choice, CITY, CLEO, type EventOut, first, GHOST, INK, lookFor, type Mood, PERSON, type Post, type QuadView, tokens, TOP, wayfind, X } from '@cleo/shared';
import { type ComponentRef, memo, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SvgBox, { Path, Polygon } from 'react-native-svg';
import { runOnJS } from 'react-native-worklets';
import { clamp, go, isCalm, project, rub } from '@/lib/spring';
import { Rope } from './rope';
import { Bar, Dock, Passer, st, Waver } from './screen';
import { type Arms, Card, Dots, fig, Figure, LOUD, Mark, s, Svg } from './ui';

const c = tokens.color;
const F = 0.82; // how big people are in front
const LOOSE = 74; // how far a string sags when something it depends on is broken
const paint = { ok: c.ready, bad: c.trouble, time: '#fff' };
const words = { ok: 'ready', bad: 'needs someone', time: 'waiting' };
const Town = memo(function Town() { return <Svg xml={`<svg viewBox="0 0 2800 170" fill="${c.sand}">${CITY}</svg>`} w={2800} h={170} />; });

type Page = ComponentRef<typeof ScrollView>;
type Props = { view: QuadView; event?: EventOut; title: string; pick: (key: string) => void; home: () => void; says: ReactNode; children?: ReactNode };
/** The home screen's frame: the moving quad, what Cleo says about it, and the cards below. */
export function QuadFrame({ view, event, title, pick, home, says, children }: Props) {
  const { top, bottom } = useSafeAreaInsets();
  const page = useRef<Page>(null);
  const { height } = useWindowDimensions();
  const card = useRef(0);
  // On a small phone the question can end up under the dock, so bring its buttons into view.
  useEffect(() => { if (!view.picked) return; const t = setTimeout(() => { const under = card.current + 110 + bottom - height; if (under > 0) page.current?.scrollTo({ y: under, animated: true }); }, 350); return () => clearTimeout(t); }, [view.picked, height, bottom]);
  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <ScrollView ref={page} contentContainerStyle={{ paddingBottom: 130 + bottom }} keyboardShouldPersistTaps="handled">
        <View style={[st.wrap, { paddingTop: top + 6, marginBottom: -56, zIndex: 7 }]}><Bar way={wayfind(`/events/${event?.id ?? ''}`, { event })} /></View>
        <View><Scene view={view} top={0} page={page} pick={pick} home={home} />
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 62, left: 0, right: 0 }}><View pointerEvents="box-none" style={st.wrap}><Text style={s.h1} accessibilityRole="header" accessibilityLiveRegion="polite">{title}</Text></View></View></View>
        <View style={[st.wrap, { gap: 24, marginTop: -6 }]}>
          <View onLayout={(e) => { card.current = 550 + top + e.nativeEvent.layout.height; }}><Card>{says}</Card><SvgBox width={34} height={24} viewBox="0 0 34 24" style={{ position: 'absolute', left: 30, top: -20 }}><Path d="M3 24L15 3l16 21" fill="#fff" stroke={INK} strokeWidth={3.5} strokeLinejoin="round" /></SvgBox></View>
          {children}
        </View>
      </ScrollView>
      <Dock />
    </View>
  );
}

function Scene({ view, top, page, pick, home }: { view: QuadView; top: number; page: RefObject<Page | null>; pick: (k: string) => void; home: () => void }) {
  const { width: W } = useWindowDimensions();
  const [H, G] = [500 + top, 325 + top]; // height, and where the ground starts
  const { state, posts, gap, picked, asked } = view;
  const people = view.choices.filter((x) => x.person).slice(0, 3);
  const range = useMemo((): [number, number] => {
    const last = X[Math.max(0, posts.length - 1)];
    return W >= last - X[0] + 240 ? [(X[0] + last) / 2, (X[0] + last) / 2] : [W / 2 - 60, last + 150 - W / 2];
  }, [W, posts.length]);
  const focus = clamp(gap != null ? X[gap] + 90 : 430, range[0], range[1]);
  const cam = useSharedValue(focus);
  const from = useSharedValue(0);
  useEffect(() => { cam.value = go(focus, 'slide'); }, [focus, picked, cam]);

  /* ---- speech ---- */
  const [said, setSaid] = useState<{ x: number; y: number; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((x = 0, y = 0, text = '', stay = 0) => {
    clearTimeout(timer.current);
    setSaid(text ? { x, y, text } : null);
    if (stay) timer.current = setTimeout(() => setSaid(null), stay);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  /* ---- the string ---- */
  const sags = [useSharedValue(12), useSharedValue(12), useSharedValue(12)];
  const tight = (i: number) => posts[i]?.status === 'ok' && posts[i + 1]?.status === 'ok';
  const rest = posts.slice(1).map((_, i) => (tight(i) ? 12 : posts[i].status === 'bad' || posts[i + 1].status === 'bad' || (gap != null && i >= gap) ? (picked || state === 'waiting' ? 40 : LOOSE) : 26));
  const pull = rest.join();
  const relax = useCallback(() => { pull.split(',').forEach((v, i) => { if (v) sags[i].value = go(Number(v), 'string'); }); }, [pull]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(relax, [relax]);

  const was = useRef(state);
  const [party, setParty] = useState(0);
  useEffect(() => { if (state === 'set' && ['waiting', 'trouble', 'ask'].includes(was.current)) setParty((n) => n + 1); was.current = state; }, [state]);

  const pan = Gesture.Pan().enabled(!['load', 'empty'].includes(state) && range[0] !== range[1]).activeOffsetX([-8, 8]).failOffsetY([-12, 12])
    .onStart(() => { from.value = cam.value; runOnJS(say)(); })
    .onUpdate((e) => { const x = from.value - e.translationX; cam.value = x < range[0] ? range[0] + rub(x - range[0], 160) : x > range[1] ? range[1] + rub(x - range[1], 160) : x; })
    .onEnd((e) => { cam.value = go(clamp(cam.value - project(e.velocityX), range[0], range[1]), 'slide', -e.velocityX); });
  const world = useAnimatedStyle(() => ({ transform: [{ translateX: W / 2 - cam.value }] }));
  const shown = !['load', 'empty'].includes(state);
  const mood: Mood = state === 'trouble' ? 'sad' : state === 'error' ? 'flat' : 'happy';
  const arms: Arms = state === 'empty' ? 'wave' : party && state === 'set' ? 'cheer' : 'down';
  const seat = ART[posts[gap ?? 0]?.art ?? 'desk'].at;

  return (
    <GestureDetector gesture={pan}>
      <View style={{ height: H, overflow: 'hidden' }} accessibilityLabel="The quad">
        {state !== 'error' && <Dots w={W} h={G} />}
        <View style={{ position: 'absolute', left: 0, right: 0, top: G, bottom: 0, backgroundColor: state === 'error' ? c.sand : c.lead, borderTopWidth: 4, borderColor: INK }} />
        <Animated.View style={[{ position: 'absolute', top: G, left: 0, zIndex: 1, opacity: state === 'error' ? 0.4 : 1 }, world]}>
          <View style={{ position: 'absolute', left: -900, top: -170 }}><Town /></View>
          {state === 'empty' && <View style={{ position: 'absolute', left: 310, top: -150 }}><Svg w={240} h={150} xml={`<svg viewBox="0 0 240 150" fill="none" stroke="${INK}" stroke-width="3.5" stroke-dasharray="10 9" stroke-linejoin="round"><path d="M22 58L48 12h144l26 46zM34 58v90M206 58v90"/></svg>`} /></View>}
          {shown && posts.map((p, i) => <Back key={p.key} p={p} i={i} asked={i === gap ? asked : undefined} cheer={state === 'set'} empty={i === gap && !p.people.length && !picked && !asked && ['trouble', 'waiting'].includes(state)} />)}
        </Animated.View>
        {shown && !['error'].includes(state) && people.map((x, i) => <Free key={x.key} choice={x} i={i} W={W} H={H} at={[gap == null ? null : X[gap] - 120 + seat[0], G + TOP + seat[1] - 106 * PERSON]} focus={focus} cam={cam} sags={sags} gap={gap} active={['trouble', 'ask'].includes(state)}
          picked={picked === x.key} page={page} say={say} relax={relax} pick={pick} home={home} />)}
        <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', top: G, left: 0, zIndex: 3, opacity: state === 'error' ? 0.4 : 1 }, world]}>
          {shown && <>
            {posts.map((p, i) => ART[p.art].front && <View key={p.key} pointerEvents="none" style={{ position: 'absolute', left: X[i] - 120, top: TOP }}><Svg w={240} h={200} xml={`<svg viewBox="0 0 240 200">${ART[p.art].front}</svg>`} /></View>)}
            {posts.length > 1 && <SvgBox pointerEvents="none" width={X[posts.length - 1] - X[0]} height={120} style={{ position: 'absolute', left: X[0], top: TOP, overflow: 'visible' }}>
              {posts.slice(1).map((_, i) => { const d = X[i + 1] - X[i]; return <Rope key={i} x={X[i] - X[0]} y={0} gap={d} count={Math.round(d / 27)} sag={sags[i]} colour={tight(i) ? c.ready : '#fff'} size={9} />; })}</SvgBox>}
            {posts.map((p, i) => <Pressable key={p.key} style={{ position: 'absolute', left: X[i] - 100, top: 0, width: 200, height: 44, alignItems: 'center', paddingTop: 8 }} accessibilityRole="button" accessibilityLabel={`${p.name}: ${words[p.status]}. ${p.tip}`}
              onPress={() => { const to = clamp(X[i], range[0], range[1]); cam.value = go(to, 'slide'); say(X[i] - to + W / 2, G - 118, p.tip, 3500); }}><View style={q.sign}><Mark is={p.status} size={18} /><Text style={q.signText}>{p.name}</Text></View></Pressable>)}
          </>}
        </Animated.View>
        {state === 'load' && <View style={StyleSheet.absoluteFill}><Passer colour={c.lead} top={G - 46} /></View>}
        <View pointerEvents="none" style={{ position: 'absolute', zIndex: 2, left: (W < 380 ? 58 : 64) - 50, top: H - 10 - 106 * F * 1.06 - 20, transformOrigin: [50, 20, 0], transform: [{ scale: F * 1.06 }] }}><Waver look={{ ...CLEO, board: arms === 'down' ? 1 : 0 }} mood={mood} on={arms !== 'down'} arms={arms} /></View>
        {said && <View pointerEvents="none" style={{ position: 'absolute', zIndex: 8, left: clamp(said.x, 124, W - 124) - 114, width: 228, bottom: H - said.y, alignItems: 'center' }}><View style={q.say} accessibilityLiveRegion="polite"><Text style={{ fontFamily: fig(600), fontSize: 15, lineHeight: 20, color: INK }}>{said.text}</Text></View></View>}
        {party > 0 && state === 'set' && <Burst key={party} x={W / 2} y={G - 138} />}
      </View>
    </GestureDetector>
  );
}

/** A post and whoever is working there. */
const Back = memo(function Back({ p, i, asked, cheer, empty }: { p: Post; i: number; asked?: { id: number; name: string }; cheer: boolean; empty: boolean }) {
  const { back, at: [x, y] } = ART[p.art];
  const there = asked ? [asked] : p.people.slice(0, 2);
  return <View style={{ position: 'absolute', left: X[i] - 120, top: TOP, width: 240, height: 200 }}>
    <Svg w={240} h={200} xml={`<svg viewBox="0 0 240 200">${back.replaceAll('class="c"', `fill="${paint[p.status]}"`)}${empty ? `<g transform="translate(${x - 120} ${y - 172})">${GHOST}</g>` : ''}</svg>`} />
    {there.map((who, k) => <View key={who.id} style={{ position: 'absolute', left: x + (k ? 46 : there.length > 1 ? -20 : 0) - 50, top: y - 106 * PERSON - 20, opacity: asked ? 0.5 : 1, transformOrigin: [50, 20, 0], transform: [{ scale: PERSON }] }}><Figure look={lookFor(who.id)} mood={p.status === 'ok' ? 'happy' : 'flat'} arms={cheer && p.art === 'stage' ? 'cheer' : 'down'} /></View>)}
  </View>;
});

type FreeProps = {
  choice: Choice; i: number; W: number; H: number; at: [number | null, number]; focus: number; cam: SharedValue<number>; sags: SharedValue<number>[]; gap: number | null; active: boolean; picked: boolean;
  page: RefObject<Page | null>; say: (x?: number, y?: number, text?: string, stay?: number) => void; relax: () => void; pick: (k: string) => void; home: () => void;
};
/** Someone who's free. Pick them up and drop them into the empty post. The string pulls tighter the closer they get. */
function Free({ choice, i, W, H, at, focus, cam, sags, gap, active, picked, page, say, relax, pick, home }: FreeProps) {
  const name = first(choice.person!.name);
  const bench: [number, number] = [W < 380 ? W - 204 + i * 78 : W - 226 + i * 86, H - 34 - 106 * F];
  const seat: [number, number] = [at[0] === null ? bench[0] : W / 2 + at[0] - focus, at[1]];
  const [x, y, r, z] = [useSharedValue(bench[0]), useSharedValue(bench[1]), useSharedValue(0), useSharedValue(F)];
  const fx = useSharedValue(0);
  const fy = useSharedValue(0);
  const near = useSharedValue(false);
  const seated = useSharedValue(false);
  const [held, setHeld] = useState(false);
  const no = choice.fit === 'no';

  useEffect(() => {
    // A person in the post moves with the quad. Settle that difference when they come or go, so they never jump.
    if (!picked && seated.value) x.value += focus - cam.value;
    seated.value = picked;
    x.value = go(picked ? seat[0] : bench[0], 'drop');
    y.value = go(picked ? seat[1] : bench[1], 'drop');
    z.value = go(picked ? PERSON : F, 'drop');
    r.value = go(0, 'wobble');
  }, [picked, W, H, seat[0], seat[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  const offer = () => {
    if (!no) return pick(choice.key);
    say(bench[0], bench[1] - 32, `${name} can't: ${choice.hint}`, 4000);
    r.value = withSequence(withTiming(-7, { duration: 90 }), withTiming(7, { duration: 90 }), go(0, 'wobble'));
  };
  const lift = () => { setHeld(true); say(); if (picked) home(); };
  const hint = (on: boolean, hx: number, hy: number) => (on ? say(hx, hy, no ? `${name} can't: ${choice.hint}` : choice.hint) : say());
  const drop = (lands: boolean) => { setHeld(false); say(); relax(); if (lands) offer(); };
  const slack = sags.slice(gap ?? 3);

  const pan = Gesture.Pan().enabled(active).minDistance(6).blocksExternalGesture(page as RefObject<never>)
    .onStart(() => {
      if (seated.value) { x.value += focus - cam.value; seated.value = false; }
      fx.value = x.value; fy.value = y.value;
      z.value = go(F * 1.12, 'drop');
      cam.value = go(focus, 'slide');
      runOnJS(lift)();
    })
    .onUpdate((e) => {
      x.value = fx.value + e.translationX;
      y.value = fy.value + e.translationY;
      r.value = go(clamp(e.velocityX / 28, -32, 32), 'wobble');
      const d = Math.hypot(x.value - seat[0], y.value - seat[1] - 30);
      if (!no) for (const v of slack) v.value = go(LOOSE - (LOOSE - 26) * clamp(1 - (d - 40) / 240, 0, 1), 'string');
      if (d < 150 !== near.value) { near.value = d < 150; runOnJS(hint)(near.value, x.value, y.value - 34); }
    })
    .onEnd((e) => {
      const to = Math.hypot(x.value + project(e.velocityX, 0.985) - seat[0], y.value + project(e.velocityY, 0.985) - seat[1] - 30);
      const lands = Math.hypot(x.value - seat[0], y.value - seat[1] - 30) < 125 || to < 100;
      near.value = false;
      r.value = go(0, 'wobble');
      if (!lands || no) { x.value = go(bench[0], 'drop', e.velocityX); y.value = go(bench[1], 'drop', e.velocityY); z.value = go(F, 'drop'); }
      runOnJS(drop)(lands);
    });
  const tap = Gesture.Tap().enabled(active).onEnd(() => { runOnJS(offer)(); });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value + (seated.value ? focus - cam.value : 0) }, { translateY: y.value }, { rotate: `${r.value}deg` }, { scale: z.value }] }));
  return <>
    <GestureDetector gesture={Gesture.Race(pan, tap)}>
      <Animated.View style={[{ position: 'absolute', left: -50, top: -20, width: 100, height: 130, transformOrigin: [50, 20, 0], zIndex: held ? 7 : 2 }, style]} accessible accessibilityRole="button" accessibilityLabel={no ? `${choice.person!.name} can't: ${choice.hint}` : `Send ${choice.person!.name}. ${choice.hint}`}
        accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => active && offer()}><Figure look={lookFor(choice.person!.id)} mood={held ? 'oh' : 'happy'} arms={held ? 'cheer' : 'down'} /></Animated.View>
    </GestureDetector>
    {!held && !picked && <Text style={{ position: 'absolute', zIndex: 2, left: bench[0] - 50, width: 100, top: H - 27, textAlign: 'center', fontFamily: fig(700), fontSize: 15, lineHeight: 18, color: INK }}>{name}</Text>}
  </>;
}

const STAR = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * 6.283; const r = i % 2 ? 0.72 : 1; return `${(95 + Math.cos(a) * 94 * r).toFixed(1)},${(80 + Math.sin(a) * 74 * r).toFixed(1)}`; }).join(' ');
/** "Back on!", for a second and a half, when the string pulls tight again. */
function Burst({ x, y }: { x: number; y: number }) {
  const z = useSharedValue(0);
  useEffect(() => { if (!isCalm()) z.value = withSequence(withSpring(1, { mass: 1, stiffness: 320, damping: 14 }), withDelay(1100, withTiming(0, { duration: 200 }))); }, [z]);
  const style = useAnimatedStyle(() => ({ opacity: z.value > 0.02 ? 1 : 0, transform: [{ scale: z.value }, { rotate: `${(1 - z.value) * -14}deg` }] }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', zIndex: 9, left: x - 95, top: y - 80, width: 190, height: 160, alignItems: 'center', justifyContent: 'center' }, style]}>
    <SvgBox width={190} height={160} style={StyleSheet.absoluteFill}><Polygon points={STAR} fill="#fff" stroke={INK} strokeWidth={4} strokeLinejoin="round" /></SvgBox>
    <Text style={{ fontFamily: LOUD, fontSize: 37, lineHeight: 42, color: INK, transform: [{ rotate: '-5deg' }] }}>Back on!</Text></Animated.View>;
}

const q = StyleSheet.create({
  sign: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 99, paddingVertical: 4, paddingLeft: 6, paddingRight: 11 },
  signText: { fontFamily: fig(700), fontSize: 14, lineHeight: 18, color: INK },
  say: { backgroundColor: '#fff', borderWidth: 3, borderColor: INK, borderRadius: 16, paddingHorizontal: 13, paddingVertical: 8 },
});
