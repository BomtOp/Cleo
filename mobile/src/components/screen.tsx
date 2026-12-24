import { type ApiError, CLEO, INK, type Look, type Mood, type Spot, TABS, tokens, useLook, type Way, wayfind } from '@cleo/shared';
import { router, usePathname } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { ring, signOut, useLooks, useMe, useNews, useToast, waiting } from '@/lib/data';
import { isCalm, saveCalm } from '@/lib/spring';
import { type Arms, Acts, Big, Btn, Card, Dots, fig, Figure, Mark, Panel, s, Switch, TextBtn, Walker } from './ui';

const c = tokens.color;
const ICONS = {
  home: '<path d="M3 12L14 4l11 8M6 11v13h16V11"/><path d="M11 24v-7h6v7"/>',
  events: '<path d="M4 7h20v17H4zM4 12h20M9 3v6M19 3v6"/>',
  clubs: '<circle cx="10" cy="9" r="5"/><path d="M2 24c0-6 3-9 8-9s8 3 8 9M19 5a5 5 0 010 9M22 16c3 1 4 4 4 8"/>',
  inbox: '<path d="M4 21h20l-3-5v-5a7 7 0 00-14 0v5zM11 25h6"/>',
  me: '<circle cx="14" cy="9" r="5.5"/><path d="M4 25c0-6 4-9 10-9s10 3 10 9"/>',
};
const Icon = ({ is, on, size = 26 }: { is: keyof typeof ICONS; on?: boolean; size?: number }) => <SvgXml width={size} height={size} xml={`<svg viewBox="0 0 28 28" fill="${on ? c.sand : 'none'}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${ICONS[is]}</svg>`} />;

/** The same five places on every page. Going back to one you came from closes what's on top of it, so Back never gets long. */
export function Dock() {
  const path = usePathname();
  const way = wayfind(path);
  const { data: me } = useMe();
  useLooks(!!me);
  const unread = useNews(!!me, ring)?.unread ?? 0;
  const { bottom } = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[st.dockAt, { bottom: Math.max(16, bottom + 6) }]}>
      <View style={[s.under, { borderRadius: tokens.radius.dock, top: 5, left: 5, right: -5, bottom: -5 }]} />
      <View style={st.dock} accessibilityRole="tablist">
        {TABS.map(([name, icon, href], i) => {
          const on = way.tab === href;
          return <Pressable key={name} style={i === 2 ? { width: 84, alignItems: 'center' } : st.tab} onPress={() => path !== href && router.dismissTo(href as '/')} accessibilityRole="tab" accessibilityLabel={name === 'Inbox' && unread ? `Inbox, ${unread} new` : name} accessibilityState={{ selected: on }}>
            {i === 2 ? <View style={{ marginTop: -28 }}><View style={[s.under, { borderRadius: 40, top: 5, left: 0, right: 0, bottom: -5 }]} /><View style={[st.mid, on && { backgroundColor: c.sand }]}><Icon is={icon} /><Text style={st.tabText}>{name}</Text></View></View>
              : <><View><Icon is={icon} on={on} />{name === 'Inbox' && unread > 0 && <View style={st.count}><Text style={{ fontFamily: fig(800), fontSize: 12, lineHeight: 15, color: INK }}>{unread > 9 ? '9+' : unread}</Text></View>}</View><Text style={st.tabText}>{name}</Text>{on && <View style={{ width: 20, height: 4, borderRadius: 4, backgroundColor: INK, marginBottom: -5 }} />}</>}
          </Pressable>;
        })}
      </View>
    </View>
  );
}

/** The way back, then the sections of the event, the club or your own things. */
export function Bar({ way }: { way: Way }) {
  const path = usePathname();
  const swap = (href: string) => path !== href && router.replace(href as '/'); // so Back leaves the event instead of retracing every section
  return <>
    <View style={st.bar}>
      {way.crumbs.length ? way.crumbs.map(([name, href], i) => <Pressable key={href} style={[st.crumb, i > 0 && { flexShrink: 1 }]} onPress={() => path !== href && router.dismissTo(href as '/')} accessibilityRole="link" accessibilityLabel={i ? name : `Back to ${name}`}>
        <Text style={[st.barText, !i && { color: c.mute }]} numberOfLines={1}>{i ? `/ ${name}` : `‹ ${name}`}</Text></Pressable>) : <Pressable style={st.crumb} onPress={() => path !== '/campus' && router.dismissTo('/campus' as '/')} accessibilityRole="link" accessibilityLabel="Cleo home"><Text style={st.barText}>Cleo</Text></Pressable>}
    </View>
    {way.sections.length > 1 && <View style={st.sections} accessibilityRole="tablist">{way.sections.map((x) => <Pressable key={x.name} style={[st.part, x === way.section && { borderColor: c.lead }]} onPress={() => swap(x.pages[0][1])} accessibilityRole="tab" accessibilityState={{ selected: x === way.section }}><Text style={{ fontFamily: fig(x === way.section ? 800 : 700), fontSize: 15, lineHeight: 20, color: INK }}>{x.name}</Text></Pressable>)}</View>}
    {(way.section?.pages.length ?? 0) > 1 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>{way.section!.pages.map(([name, href]) => { const on = path === href || (name !== 'Overview' && path.startsWith(`${href}/`)); return <Pressable key={href} style={[st.section, on && { backgroundColor: '#fff', borderColor: INK }]} onPress={() => swap(href)} accessibilityRole="tab" accessibilityState={{ selected: on }}><Text style={s.bold}>{name}</Text></Pressable>; })}</View>}
  </>;
}

/** What belongs to this phone rather than to the person. */
export function Settings() {
  const [calm, setCalm] = useState(isCalm());
  return <Panel title="This device"><Switch on={calm} set={(v) => { setCalm(v); saveCalm(v); }}>Less movement</Switch><Acts><Btn onClick={() => signOut().then(() => router.replace('/signin'))}>Sign out</Btn></Acts></Panel>;
}

/** Someone standing on the strip of ground. x is a percentage of its width. */
type StanderProps = { look: Look; x: number; name?: string; note?: string; mood?: Mood; wave?: boolean; size?: number };
export function Stander({ look, x, name, note, mood, wave, size = 0.9 }: StanderProps) {
  return <>
    <View style={{ position: 'absolute', left: `${x}%`, marginLeft: -50, top: 136 - 126 * size, transformOrigin: '50% 0%', transform: [{ scale: size }] }}><Waver look={look} mood={mood} on={!!wave} /></View>
    {!!name && <View style={{ position: 'absolute', left: `${x}%`, marginLeft: -60, width: 120, top: 147 }}><Text style={st.who} numberOfLines={1}>{name}</Text>{!!note && <Text style={[st.who, { fontSize: 13 }]} numberOfLines={1}>{note}</Text>}</View>}
  </>;
}
/** A small hop when they start waving, and one arm up. */
export function Waver({ look, mood, on, arms = 'wave' }: { look: Look; mood?: Mood; on: boolean; arms?: Arms }) {
  const y = useSharedValue(0);
  useEffect(() => { if (on && !isCalm()) y.value = withTiming(-14, { duration: 160, easing: Easing.out(Easing.quad) }, () => { y.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.quad) }); }); }, [on, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={style}><Figure look={look} mood={mood} arms={on ? arms : 'down'} /></Animated.View>;
}
/** A real person, however they've chosen to look. */
export const Person = ({ id, ...p }: Omit<StanderProps, 'look'> & { id: number }) => <Stander {...p} look={useLook(id)} />;
export const Crowd = ({ people }: { people: { id: number; name: string; note?: string }[] }) => (
  <Set>{people.slice(0, 5).map((p, i, all) => <Person key={p.id} id={p.id} x={(100 / all.length) * (i + 0.5)} name={p.name.split(' ')[0]} note={p.note} wave={!i} size={all.length > 3 ? 0.75 : 0.9} />)}</Set>
);
/** The strip the characters stand on. */
export const Set = ({ children }: { children: ReactNode }) => <View style={StyleSheet.absoluteFill}>{children}</View>;
const Cleo = ({ mood = 'happy' as Mood, wave = true }) => <Set><Stander look={{ ...CLEO, board: wave ? 0 : 1 }} x={16} mood={mood} wave={wave} size={0.95} /></Set>;

export const Walkers = () => <Set>{['#FF9330', '#27A8FF', '#FF6FB1'].map((k, i) => <Passer key={k} colour={k} wait={i * 1330} />)}</Set>;
export function Passer({ colour, wait = 0, top = 90 }: { colour: string; wait?: number; top?: number }) {
  const [step, setStep] = useState(0);
  const x = useSharedValue(-40);
  useEffect(() => {
    if (isCalm()) { x.value = 60 + wait / 12; return; }
    x.value = withDelay(wait, withRepeat(withTiming(430, { duration: 4000, easing: Easing.linear }), -1));
    const t = setInterval(() => setStep((n) => 1 - n), 180);
    return () => clearInterval(t);
  }, [x, wait]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return <Animated.View style={[{ position: 'absolute', top, left: 0 }, style]}><Walker colour={colour} step={step} /></Animated.View>;
}

type Load = { data?: unknown; error?: ApiError; mutate: () => unknown };
type ScreenProps = {
  title: ReactNode; children: ReactNode; scene?: ReactNode; height?: number; needs?: Load[]; wide?: boolean; bare?: boolean; event?: Spot; club?: Spot;
  empty?: { title: string; say: string; action?: ReactNode } | false | null;
};
/** Every screen but an event's overview: where you are, the page's name, how things stand, then cards. Also draws the waiting, offline and empty states. */
export function Screen({ title, children, scene, height = 190, needs = [], bare, event, club, empty }: ScreenProps) {
  const path = usePathname();
  const { data: me } = useMe();
  const way = wayfind(path, { event, club, student: !me || me.campus_role === 'student' });
  const { top, bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [pulling, setPulling] = useState(false);
  const failed = needs.find((n) => n.error && n.data === undefined)?.error;
  const loading = !failed && needs.some((n) => n.data === undefined);
  const stale = needs.some((n) => n.error?.offline && n.data !== undefined);
  useEffect(() => { if (failed?.status === 401) router.replace({ pathname: '/signin', params: { next: path } }); }, [failed, path]);
  const head = failed ? (failed.offline ? "You're offline" : failed.status === 404 ? "Can't find that" : failed.status === 403 ? 'Not yours to open' : 'That went wrong') : loading ? 'One moment' : empty ? empty.title : title;
  const again = () => Promise.all(needs.map((n) => n.mutate()));
  // Inside a section the page's own name stays put and the news goes under it.
  const h = way.section && !way.front && (!scene || failed || loading || empty) ? 0 : failed || loading || empty ? 190 : height; // 0 leaves the strip out
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: top + 6, paddingBottom: bare ? 40 + bottom : 130 + bottom }}
        refreshControl={<RefreshControl refreshing={pulling} tintColor={INK} onRefresh={() => { setPulling(true); again().finally(() => setPulling(false)); }} />}>
        <View style={st.wrap}>{bare ? <View style={st.bar}><Text style={st.barText}>Cleo</Text></View> : <Bar way={way.front ? { ...way, crumbs: way.crumbs.slice(0, 1) } : way} />}
          <Text style={s.h1} accessibilityRole="header" accessibilityLiveRegion="polite">{way.page ?? head}</Text>{!!way.page && head !== way.page && <Text style={st.sub} accessibilityLiveRegion="polite">{head}</Text>}</View>
        {!!h && <View style={{ height: h, marginTop: 8, overflow: 'hidden' }}>
          <Dots w={width} h={h - 58} /><View style={st.earth} />
          <View style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>{failed ? <Cleo mood="flat" wave={false} /> : loading ? <Walkers /> : empty ? <Cleo /> : scene ?? <Cleo />}</View>
        </View>}
        <View style={[st.wrap, { gap: 24, paddingTop: 18 }]}>
          {failed ? <Panel><Big>{failed.message}</Big><Acts><Btn go onClick={again}>Try again</Btn><Btn small href={failed.offline ? '/signin' : '/'}>{failed.offline ? 'Server' : 'Home'}</Btn></Acts></Panel>
            : loading ? <Card><View accessibilityLabel="Loading" accessible>{([80, 62, 71, 50] as const).map((w) => <View key={w} style={{ width: `${w}%`, height: 16, borderRadius: 9, backgroundColor: c.line, marginVertical: 6 }} />)}</View></Card>
            : empty ? <Panel><Big>{empty.say}</Big>{empty.action && <Acts>{empty.action}</Acts>}</Panel>
            : <>
              {stale && <Stale />}
              {children}
            </>}
        </View>
      </ScrollView>
      {!bare && <Dock />}
    </KeyboardAvoidingView>
  );
}
export function Stale() {
  const kept = waiting().length;
  return <View style={st.banner} accessibilityRole="alert"><Mark is="time" /><Text style={[s.bold, { flex: 1 }]}>You're offline. This is how things last stood.{kept > 0 && ` ${kept === 1 ? 'One change is' : `${kept} changes are`} waiting to go through.`}</Text></View>;
}

export function Toaster() {
  const [t, close] = useToast();
  const { bottom } = useSafeAreaInsets();
  if (!t) return null;
  return <View pointerEvents="box-none" style={{ position: 'absolute', left: 20, right: 20, bottom: 112 + bottom, alignItems: 'center' }}><Card style={{ paddingVertical: 8, borderRadius: 18 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }} accessibilityLiveRegion="polite"><Text style={[s.bold, { flexShrink: 1, paddingVertical: 8 }]}>{t.text}</Text>{t.undo && <TextBtn onClick={() => { t.undo!(); close(); }}>{t.label}</TextBtn>}</View></Card></View>;
}

export const st = StyleSheet.create({
  wrap: { width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20 },
  earth: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 54, backgroundColor: c.lead, borderTopWidth: 4, borderColor: INK },
  dockAt: { position: 'absolute', left: 16, right: 16, maxWidth: 420, alignSelf: 'center', marginHorizontal: 'auto' },
  dock: { height: tokens.size.dock, flexDirection: 'row', backgroundColor: '#fff', borderWidth: 3.5, borderColor: INK, borderRadius: tokens.radius.dock },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabText: { fontFamily: fig(700), fontSize: 13, lineHeight: 15, color: INK },
  mid: { width: 78, height: 78, borderRadius: 39, borderWidth: 3.5, borderColor: INK, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', gap: 3 },
  barText: { fontFamily: fig(800), fontSize: 17, lineHeight: 22, color: INK },
  count: { position: 'absolute', left: 16, top: -8, minWidth: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: INK, backgroundColor: c.trouble, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: 8 },
  crumb: { minHeight: 48, justifyContent: 'center' },
  sections: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 3, borderColor: INK, marginBottom: 8 },
  part: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, borderBottomWidth: 6, borderColor: 'transparent' },
  sub: { fontFamily: fig(700), fontSize: 18, lineHeight: 24, color: c.mute, marginTop: 2 },
  who: { fontFamily: fig(700), fontSize: 15, lineHeight: 18, color: INK, textAlign: 'center' },
  section: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 99, borderWidth: 2.5, borderColor: 'transparent' },
  banner: { flexDirection: 'row', gap: 9, alignItems: 'center', backgroundColor: c.sand, borderWidth: 2.5, borderColor: INK, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
});
