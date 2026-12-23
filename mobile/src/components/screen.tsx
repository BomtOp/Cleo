import { type ApiError, CLEO, INK, type Look, lookFor, type Mood, type Notifications, tokens } from '@cleo/shared';
import { router, usePathname } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { signOut, useApi, useEventHere, useMe, useToast, waiting } from '@/lib/data';
import { open } from '@/lib/route';
import { isCalm, saveCalm } from '@/lib/spring';
import { type Arms, Acts, Big, Btn, Card, Dots, fig, Figure, Mark, Panel, s, Switch, TextBtn, Walker } from './ui';

const c = tokens.color;
const ICONS = {
  quad: '<path d="M3 12L14 4l11 8M6 11v13h16V11"/><path d="M11 24v-7h6v7"/>',
  crew: '<circle cx="10" cy="9" r="5"/><path d="M2 24c0-6 3-9 8-9s8 3 8 9M19 5a5 5 0 010 9M22 16c3 1 4 4 4 8"/>',
  report: '<path d="M5 11v7h4l10 5V6L9 11zM23 11v7"/>',
  kit: '<path d="M3 10h22v14H3zM10 10V5h8v5M3 16h22"/>',
  notes: '<path d="M6 3h16v22H6zM11 9h6M11 14h6"/>',
  ticket: '<path d="M3 8h22v4a3 3 0 000 5v4H3v-4a3 3 0 000-5zM17 8v13"/>',
  bell: '<path d="M4 21h20l-3-5v-5a7 7 0 00-14 0v5zM11 25h6"/>',
  me: '<circle cx="14" cy="9" r="5"/><path d="M4 25c0-7 4-10 10-10s10 3 10 10"/>',
};
const Icon = ({ is, on, size = 26 }: { is: keyof typeof ICONS; on?: boolean; size?: number }) => <SvgXml width={size} height={size} xml={`<svg viewBox="0 0 28 28" fill="${on ? c.sand : 'none'}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${ICONS[is]}</svg>`} />;

/** The five places people go most. Going back to one you came from closes what's on top of it, so Back never gets long. */
export function Dock() {
  const path = usePathname();
  const e = useEventHere(path);
  const { bottom } = useSafeAreaInsets();
  const base = `/events/${e}`;
  const items: [string, keyof typeof ICONS, string][] = e
    ? [['Quad', 'quad', base], ['Crew', 'crew', `${base}/crew`], ['Report', 'report', `${base}/report`], ['Kit', 'kit', `${base}/resources`], ['Notes', 'notes', `${base}/notes`]]
    : [['Home', 'quad', '/campus'], ["What's on", 'notes', '/events'], ['Clubs', 'crew', '/clubs'], ['Shifts', 'kit', '/me'], ['Tickets', 'ticket', '/me/tickets']];
  return (
    <View pointerEvents="box-none" style={[st.dockAt, { bottom: Math.max(16, bottom + 6) }]}>
      <View style={[s.under, { borderRadius: tokens.radius.dock, top: 5, left: 5, right: -5, bottom: -5 }]} />
      <View style={st.dock} accessibilityRole="tablist">
        {items.map(([name, icon, href], i) => {
          const on = path === href || (!e && ['/events', '/clubs'].includes(href) && path.startsWith(`${href}/`));
          return <Pressable key={name} style={i === 2 ? { width: 84, alignItems: 'center' } : st.tab} onPress={() => path !== href && router.dismissTo(href as '/')} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected: on }}>
            {i === 2 ? <View style={{ marginTop: -28 }}><View style={[s.under, { borderRadius: 40, top: 5, left: 0, right: 0, bottom: -5 }]} /><View style={[st.mid, on && { backgroundColor: c.sand }]}><Icon is={icon} /><Text style={st.tabText}>{name}</Text></View></View>
              : <><Icon is={icon} on={on} /><Text style={st.tabText}>{name}</Text>{on && <View style={{ width: 20, height: 4, borderRadius: 4, backgroundColor: INK, marginBottom: -5 }} />}</>}
          </Pressable>;
        })}
      </View>
    </View>
  );
}

export function Bar({ event, club }: { event?: { id: number; name: string; my_role?: string }; club?: { id: number; name: string } }) {
  const [menu, setMenu] = useState<'' | 'event' | 'me'>('');
  const { data: me } = useMe();
  const { data: news } = useApi<Notifications>(me ? '/notifications' : null);
  const path = usePathname();
  const { top } = useSafeAreaInsets();
  const [calm, setCalm] = useState(isCalm());
  const base = event && `/events/${event.id}`;
  const manage = ['lead', 'organiser', 'faculty'].includes(event?.my_role ?? '');
  const links: [string, string][] = menu === 'event' ? [
    ['The quad', base!], ['Plan', `${base}/plan`], ['Programme', `${base}/schedule`], ['Map and crowds', `${base}/map`], ['Problems', `${base}/incidents`],
    ...(event!.my_role !== 'faculty' ? [['Door check-in', `${base}/door`] as [string, string]] : []),
    ...(manage ? [['Money', `${base}/money`], ['Risks', `${base}/risks`], ['Team and approval', `${base}/team`]] as [string, string][] : []),
  ] : [['My shifts and profile', '/me'], ['My tickets', '/me/tickets'], ['All events', '/events'], ['All clubs', '/clubs'], ...(me && me.campus_role !== 'student' ? [['Approvals', '/approvals'] as [string, string]] : [])];
  const pick = event && event.my_role !== 'guest';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 58 }}>
      {event && <Pressable style={[st.icon, { marginLeft: -10 }]} onPress={() => router.dismissTo('/campus' as '/')} accessibilityRole="link" accessibilityLabel="Campus home"><Icon is="quad" /></Pressable>}
      <Pressable style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityRole="button" accessibilityLabel={pick ? `${event.name}, menu` : club?.name ?? 'Cleo home'} onPress={() => (pick ? setMenu('event') : open(club ? `/clubs/${club.id}` : '/campus'))}>
        <Text style={[st.barText, { flexShrink: 1 }]} numberOfLines={1}>{pick ? event.name : club?.name ?? 'Cleo'}</Text>{pick && <Text style={st.barText}>▾</Text>}
      </Pressable>
      {me && <>
        <Pressable style={st.icon} onPress={() => open('/inbox')} accessibilityRole="button" accessibilityLabel={`Messages, ${news?.unread ?? 0} new`}><Icon is="bell" size={28} />{!!news?.unread && <View style={st.count}><Text style={{ fontFamily: fig(800), fontSize: 12, lineHeight: 15, color: INK }}>{news.unread > 9 ? '9+' : news.unread}</Text></View>}</Pressable>
        <Pressable style={st.icon} onPress={() => setMenu('me')} accessibilityRole="button" accessibilityLabel="You and settings"><Icon is="me" size={28} /></Pressable>
      </>}
      {menu !== '' && <Modal transparent animationType="fade" onRequestClose={() => setMenu('')}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu('')} accessibilityLabel="Close menu" accessibilityRole="button" />
        <View style={[{ position: 'absolute', top: top + 62, width: 300, maxHeight: '75%' }, menu === 'event' ? { left: 20 } : { right: 20 }]}><Card style={{ paddingVertical: 8 }}><ScrollView style={{ maxHeight: 480 }}>
          {links.map(([t, h], i) => <Pressable key={h} style={[st.item, i > 0 && s.rule]} onPress={() => { setMenu(''); if (path !== h) open(h); }} accessibilityRole="link"><Text style={[s.bold, path === h && s.link]}>{t}</Text></Pressable>)}
          {menu === 'me' && <><View style={s.rule}><Switch on={calm} set={(v) => { setCalm(v); saveCalm(v); }}>Less movement</Switch></View>
            <Pressable style={[st.item, s.rule]} onPress={() => { setMenu(''); signOut().then(() => router.replace('/signin')); }} accessibilityRole="button"><Text style={s.bold}>Sign out</Text></Pressable></>}
        </ScrollView></Card></View>
      </Modal>}
    </View>
  );
}

/** Someone standing on the strip of ground. x is a percentage of its width. */
export function Stander({ look, x, name, note, mood, wave, size = 0.9 }: { look: Look; x: number; name?: string; note?: string; mood?: Mood; wave?: boolean; size?: number }) {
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
export const Crowd = ({ people }: { people: { id: number; name: string; note?: string }[] }) => (
  <Set>{people.slice(0, 5).map((p, i, all) => <Stander key={p.id} look={lookFor(p.id)} x={(100 / all.length) * (i + 0.5)} name={p.name.split(' ')[0]} note={p.note} wave={!i} size={all.length > 3 ? 0.75 : 0.9} />)}</Set>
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
  title: ReactNode; children: ReactNode; scene?: ReactNode; height?: number; needs?: Load[]; wide?: boolean; bare?: boolean; tabs?: [string, string][];
  event?: { id: number; name: string; my_role?: string }; club?: { id: number; name: string };
  empty?: { title: string; say: string; action?: ReactNode } | false | null;
};
/** Every screen but home: the bar, a headline, the strip of quad, then cards. Also draws the waiting, offline and empty states. */
export function Screen({ title, children, scene, height = 190, needs = [], bare, tabs, event, club, empty }: ScreenProps) {
  const path = usePathname();
  const { top, bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [pulling, setPulling] = useState(false);
  const failed = needs.find((n) => n.error && n.data === undefined)?.error;
  const loading = !failed && needs.some((n) => n.data === undefined);
  const stale = needs.some((n) => n.error?.offline && n.data !== undefined);
  useEffect(() => { if (failed?.status === 401) router.replace({ pathname: '/signin', params: { next: path } }); }, [failed, path]);
  const head = failed ? (failed.offline ? "You're offline" : failed.status === 404 ? "Can't find that" : failed.status === 403 ? 'Not yours to open' : 'That went wrong') : loading ? 'One moment' : empty ? empty.title : title;
  const again = () => Promise.all(needs.map((n) => n.mutate()));
  const h = failed || loading || empty ? 190 : height;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: top + 6, paddingBottom: bare ? 40 + bottom : 130 + bottom }}
        refreshControl={<RefreshControl refreshing={pulling} tintColor={INK} onRefresh={() => { setPulling(true); again().finally(() => setPulling(false)); }} />}>
        <View style={st.wrap}><Bar event={event} club={club} /><Text style={s.h1} accessibilityRole="header" accessibilityLiveRegion="polite">{head}</Text></View>
        <View style={{ height: h, marginTop: 8, overflow: 'hidden' }}>
          <Dots w={width} h={h - 58} /><View style={st.earth} />
          <View style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>{failed ? <Cleo mood="flat" wave={false} /> : loading ? <Walkers /> : empty ? <Cleo /> : scene ?? <Cleo />}</View>
        </View>
        <View style={[st.wrap, { gap: 24, paddingTop: 18 }]}>
          {failed ? <Panel><Big>{failed.message}</Big><Acts><Btn go onClick={again}>Try again</Btn><Btn small href={failed.offline ? '/signin' : '/'}>{failed.offline ? 'Server' : 'Home'}</Btn></Acts></Panel>
            : loading ? <Card><View accessibilityLabel="Loading" accessible>{([80, 62, 71, 50] as const).map((w) => <View key={w} style={{ width: `${w}%`, height: 16, borderRadius: 9, backgroundColor: c.line, marginVertical: 6 }} />)}</View></Card>
            : empty ? <Panel><Big>{empty.say}</Big>{empty.action && <Acts>{empty.action}</Acts>}</Panel>
            : <>
              {stale && <Stale />}
              {tabs && <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 }}>{tabs.map(([t, href]) => <Pressable key={href} style={[st.section, path === href && { backgroundColor: '#fff', borderColor: INK }]} onPress={() => path !== href && router.replace(href as '/')} accessibilityRole="tab" accessibilityState={{ selected: path === href }}><Text style={s.bold}>{t}</Text></Pressable>)}</View>}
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
  return <View pointerEvents="box-none" style={{ position: 'absolute', left: 20, right: 20, bottom: 112 + bottom, alignItems: 'center' }}><Card style={{ paddingVertical: 8, borderRadius: 18 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }} accessibilityLiveRegion="polite"><Text style={[s.bold, { flexShrink: 1, paddingVertical: 8 }]}>{t.text}</Text>{t.undo && <TextBtn onClick={() => { t.undo!(); close(); }}>Undo</TextBtn>}</View></Card></View>;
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
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', right: 4, top: 4, minWidth: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: INK, backgroundColor: c.trouble, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  item: { minHeight: 48, justifyContent: 'center' },
  who: { fontFamily: fig(700), fontSize: 15, lineHeight: 18, color: INK, textAlign: 'center' },
  section: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 99, borderWidth: 2.5, borderColor: 'transparent' },
  banner: { flexDirection: 'row', gap: 9, alignItems: 'center', backgroundColor: c.sand, borderWidth: 2.5, borderColor: INK, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
});
