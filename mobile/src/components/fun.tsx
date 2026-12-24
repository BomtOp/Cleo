/** Posters, photos, chat and the playful parts. Same names and props as the website's. */
import { type Alert, away, CLEO, clubColour, date, first, INK, type Look, lookFor, type Mood, person, type Pic, type PosterOf, posterArt, type Stamp, timeFull, tokens } from '@cleo/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Children, type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { clipUrl, photoUrl, site, toast } from '@/lib/data';
import { SvgXml } from 'react-native-svg';
import { open } from '@/lib/route';
import { isCalm } from '@/lib/spring';
import { Btn, Face, fig, Figure, LOUD, Mark, s, Svg } from './ui';

const c = tokens.color;
const Shade = ({ r = 22, by = 5 }: { r?: number; by?: number }) => <View style={[s.under, { borderRadius: r, top: by, left: by, right: -by, bottom: -by }]} />;

/* ---- posters ---- */
/** A poster for an event: the one its club uploaded, or one Cleo draws. The sticker says when, or that it's on. */
export function Poster({ e, href, big, width }: { e: PosterOf; href?: string; big?: boolean; width?: number }) {
  const [w, setW] = useState(width ?? 0);
  const on = e.status === 'live';
  const small = (width ?? w) < 190;
  return <Pressable style={width ? { width } : { flex: 1 }} disabled={!href} onPress={() => href && open(href)} accessibilityRole={href ? 'link' : 'image'} accessibilityLabel={`${e.name}, ${on ? 'on now' : date(e.starts_at)}`} onLayout={(x) => setW(x.nativeEvent.layout.width)}>
    <Shade />
    <View style={[st.poster, { backgroundColor: clubColour(e.colour)[0] }]}>
      {e.poster ? <Image source={{ uri: photoUrl(e.poster, !big) }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : w > 0 && <Svg xml={posterArt(e.name, e.colour)} w={w} h={(w * 4) / 3} />}
      <View style={[st.sticker, !!e.poster && { top: 'auto' as const, left: 'auto' as const, right: 12, bottom: 14 }, on && { backgroundColor: c.trouble }]}><Text style={st.stickerText}>{on ? 'On now!' : e.status === 'closed' ? 'Been and gone' : date(e.starts_at)}</Text></View>
      {!e.poster && <View style={[st.plate, big && { left: 16, right: 16, bottom: 18, paddingVertical: 14, paddingHorizontal: 16 }]}><Text style={{ fontFamily: LOUD, color: INK, letterSpacing: 0.4, fontSize: big ? 38 : small ? 20 : 25, lineHeight: big ? 40 : small ? 22 : 27 }}>{e.name}</Text>
        {!big && e.status !== 'closed' && <Text style={{ fontFamily: fig(600), color: c.mute, fontSize: small ? 12.5 : 13.5, lineHeight: 17, marginTop: 2 }}>{on ? "Until it's over" : `${timeFull(e.starts_at)}, ${away(e.starts_at)}`}</Text>}</View>}
    </View>
  </Pressable>;
}
/** Posters side by side, to flick through. */
export const Rail = ({ label, children }: { label: string; children: ReactNode }) => <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} style={{ marginHorizontal: -20, flexGrow: 0 }} contentContainerStyle={{ gap: 18, paddingHorizontal: 20, paddingBottom: 8 }}>
  {Children.map(children, (x) => <View style={{ width: 240 }}>{x}</View>)}</ScrollView>;
export const Wall = ({ children }: { children: ReactNode }) => {
  const list = Children.toArray(children);
  return <View style={{ gap: 18 }}>{Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => <View key={i} style={{ flexDirection: 'row', gap: 16 }}>{list[i * 2]}{list[i * 2 + 1] ?? <View style={{ flex: 1 }} />}</View>)}</View>;
};
export const Wide = ({ children }: { children: ReactNode }) => <View style={{ gap: 24 }}>{children}</View>;

/* ---- alerts ---- */
export const Alarm = ({ a, end }: { a: Alert; end?: ReactNode }) => <View><Shade r={18} by={4} /><View style={[st.alarm, { backgroundColor: a.kind === 'emergency' ? c.trouble : a.kind === 'delay' ? c.sand : '#fff' }]} accessibilityRole={a.kind === 'emergency' ? 'alert' : undefined} accessibilityLiveRegion="polite">
  <Mark is={a.kind === 'emergency' ? 'bad' : 'time'} /><View style={{ flex: 1 }}><Text style={{ fontFamily: fig(800), fontSize: 17, lineHeight: 21, color: INK }}>{a.title}</Text><Text style={[s.body, { fontSize: 15, lineHeight: 20 }]}>{a.body ? `${a.body} ` : ''}{away(a.created_at)}</Text></View>{end}</View></View>;
export const Alarms = ({ list }: { list?: Alert[] }) => (list?.length ? <View style={{ gap: 14 }}>{list.map((a) => <Alarm key={a.id} a={a} />)}</View> : null);
export const Call = ({ phone, label }: { phone: string; label: string }) => <Pressable onPress={() => Linking.openURL(`tel:${phone.replace(/ /g, '')}`).catch(() => toast(`Call ${phone}`))} accessibilityRole="link" accessibilityLabel={`Call ${label}`}><Shade r={16} by={3} /><View style={st.call}><Text style={{ fontFamily: fig(800), fontSize: 16, color: INK }}>{phone}</Text></View></Pressable>;

/* ---- a box you tick ---- */
export function Tick({ on, label, flip }: { on: boolean; label: string; flip?: () => void }) {
  return <Pressable disabled={!flip} onPress={flip} hitSlop={8} accessibilityRole={flip ? 'checkbox' : 'image'} accessibilityLabel={flip ? label : on ? 'Done' : 'Not yet'} accessibilityState={flip && { checked: on }} style={[st.tick, on && { backgroundColor: c.ready }]}>
    {on && <Svg w={24} h={24} xml={`<svg viewBox="0 0 24 24" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l5 5L19.5 7"/></svg>`} />}</Pressable>;
}

/* ---- photos ---- */
/** Choose a picture, make it small enough for a weak signal, and turn it into text the server can read. */
export function PickPhoto({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (data: string) => void }) {
  const [working, setWorking] = useState(false);
  const choose = async () => {
    setWorking(true);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (r.canceled) return;
      const { uri, width, height } = r.assets[0];
      const by = Math.min(1, 1600 / Math.max(width || 1600, height || 1600));
      const image = await ImageManipulator.manipulate(uri).resize({ width: Math.round((width || 1600) * by) }).renderAsync();
      const { base64 } = await image.saveAsync({ base64: true, compress: 0.82, format: SaveFormat.JPEG });
      if (base64) pick(base64.startsWith('data:') ? base64 : `data:image/jpeg;base64,${base64}`);
    } catch {
      toast("That file isn't a picture we can open");
    } finally {
      setWorking(false);
    }
  };
  return <Btn go={go} busy={busy || working} onClick={choose}>{children}</Btn>;
}
/** A PDF or a picture of a paper, up to 5 MB. */
export function PickFile({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (data: string, name: string) => void }) {
  const [working, setWorking] = useState(false);
  const choose = async () => {
    setWorking(true);
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, base64: true });
      if (r.canceled) return;
      const f = r.assets[0];
      if ((f.size ?? 0) > 5 * 1024 * 1024) return toast('That file is too big. Try one under 5 MB');
      pick(f.base64 ?? (await new File(f.uri).base64()), f.name);
    } catch {
      toast("Couldn't read that file");
    } finally {
      setWorking(false);
    }
  };
  return <Btn go={go} busy={busy || working} onClick={choose}>{children}</Btn>;
}
const Whole = ({ uri, alt, ratio }: { uri: string; alt: string; ratio: number }) => <Image source={{ uri }} accessibilityLabel={alt} accessible resizeMode="contain" style={[st.whole, { aspectRatio: ratio }]} />;
export function Preview({ data, alt }: { data: string; alt: string }) {
  const [ratio, setRatio] = useState(1.33);
  useEffect(() => Image.getSize(data, (w, h) => setRatio(w / h), () => {}), [data]);
  return <Whole uri={data} alt={alt} ratio={ratio} />;
}
/** A short video. The backend draws its cover, because a phone can't take a still from one without another library. */
export function PickClip({ children, go, busy, pick }: { children: ReactNode; go?: boolean; busy?: boolean; pick: (clip: string, still: string) => void }) {
  const [working, setWorking] = useState(false);
  const choose = async () => {
    setWorking(true);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoMaxDuration: 40 });
      if (r.canceled) return;
      const f = r.assets[0];
      if ((f.fileSize ?? 0) > 8 * 1024 * 1024) return toast('That video is too big. Try one under 8 MB, about half a minute');
      const data = f.uri.startsWith('data:') ? f.uri : await new File(f.uri).base64();
      if (data.length > (8 * 1024 * 1024 * 4) / 3 + 100) return toast('That video is too big. Try one under 8 MB, about half a minute');
      pick(data, '');
    } catch {
      toast("Couldn't read that file");
    } finally {
      setWorking(false);
    }
  };
  return <Btn go={go} busy={busy || working} onClick={choose}>{children}</Btn>;
}
/** `on` marks the ones that are ticked. */
export function Snaps({ list, open: show, on }: { list: Pic[]; open: (id: number) => void; on?: number[] }) {
  const { width } = useWindowDimensions();
  const w = (Math.min(width, 640) - 40 - 43 - 18) / 2;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18, paddingVertical: 6 }}>{list.map((p, i) => (
    <Pressable key={p.id} onPress={() => show(p.id)} accessibilityRole="button" accessibilityState={on ? { selected: on.includes(p.id) } : undefined} accessibilityLabel={`${p.clip ? 'Video' : 'Photo'} by ${p.by}${p.caption ? `: ${p.caption}` : ''}`} style={{ width: w, transform: [{ rotate: `${[-2, 1.5, -1, 2.2, 0.8, -1.8][i % 6]}deg` }] }}>
      <Shade r={6} by={3} /><View style={[st.snap, on?.includes(p.id) && { backgroundColor: c.lead }]}><Image source={{ uri: photoUrl(p.key, true) }} style={{ width: '100%', aspectRatio: 1, borderWidth: 2, borderColor: INK, borderRadius: 3, opacity: p.hidden || p.state === 'rejected' ? 0.3 : 1 }} /><Text style={[s.tag, { paddingTop: 6 }]} numberOfLines={1}>{p.clip ? '▶ ' : ''}{p.caption || first(p.by)}</Text></View>
      {p.state === 'waiting' ? <View style={st.love}><Text style={{ fontFamily: fig(800), fontSize: 13, color: INK }}>Waiting</Text></View> : !!p.loves && <View style={[st.love, p.loved && { backgroundColor: c.trouble }]}><Text style={{ fontFamily: fig(800), fontSize: 13, color: INK }}>♥ {p.loves}</Text></View>}
    </Pressable>))}</View>;
}
export const BigSnap = ({ p }: { p: Pic }) => <><Whole uri={photoUrl(p.key)} alt={p.caption || `Photo by ${p.by}`} ratio={p.width / p.height} />{!!p.clip && <Btn onClick={() => { Linking.openURL(clipUrl(p.key)).catch(() => toast("Can't open the video")); }}>▶ Play the video</Btn>}</>;
/** A company's logo, or its name until there is one. */
export const Logo = ({ photo, name }: { photo: string; name: string }) => <View style={st.logo}>{photo ? <Image source={{ uri: photoUrl(photo, true) }} accessibilityLabel={name} accessible resizeMode="contain" style={{ width: 120, height: 56 }} /> : <Text style={s.bold}>{name}</Text>}</View>;
export const Logos = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 4 }}>{children}</View>;
/** A code that opens one of Cleo's own pages, to print or show. */
export function PageCode({ path, label }: { path: string; label: string }) {
  const [xml, setXml] = useState('');
  useEffect(() => { fetch(`${site()}/api/qr.svg?path=${encodeURIComponent(path)}`).then((r) => (r.ok ? r.text() : '')).then((t) => setXml(t.slice(Math.max(0, t.indexOf('<svg')))), () => {}); }, [path]);
  return <View style={{ alignItems: 'center', gap: 8, marginVertical: 8 }} accessible accessibilityLabel={`QR code for ${label}`}><View style={s.qr}>{xml ? <SvgXml xml={xml} width={200} height={200} /> : null}</View><Text style={s.tag}>{label}</Text></View>;
}

/* ---- chat ---- */
/** The conversation, kept scrolled to the newest message unless someone is reading back. */
export function Talk({ last, short, children }: { last: number; short?: boolean; children: ReactNode }) {
  const box = useRef<ComponentRef<typeof ScrollView>>(null);
  const low = useRef(true);
  const { height } = useWindowDimensions();
  return <ScrollView ref={box} nestedScrollEnabled style={{ [short ? 'maxHeight' : 'height']: Math.min(520, height * 0.5), flexGrow: 0 }} contentContainerStyle={{ gap: 14, paddingVertical: 6 }} accessibilityLabel="Messages" accessibilityLiveRegion="polite"
    scrollEventThrottle={64} onScroll={({ nativeEvent: n }) => { low.current = n.contentSize.height - n.contentOffset.y - n.layoutMeasurement.height < 60; }} onContentSizeChange={() => low.current && box.current?.scrollToEnd({ animated: last > 0 })}>{children}</ScrollView>;
}
export const Bubble = ({ id, name, mine, at, loud, children }: { id: number; name: string; mine?: boolean; at: string; loud?: boolean; children: ReactNode }) => <View style={{ flexDirection: 'row', gap: 10, maxWidth: '90%', alignSelf: mine ? 'flex-end' : 'flex-start' }}>
  {!mine && (id ? <Face id={id} /> : <CleoFace />)}<View style={{ flexShrink: 1, alignItems: mine ? 'flex-end' : 'flex-start' }}><Text style={s.small}>{mine ? 'You' : name}, {timeFull(at)}</Text>
    <View style={[st.said, mine ? { borderTopLeftRadius: 18, borderTopRightRadius: 4, backgroundColor: '#D6EEFF' } : null, loud && { backgroundColor: c.sand }]}>{Children.map(children, (x) => (typeof x === 'string' ? <Text style={s.semi}>{x}</Text> : x))}</View></View></View>;

/** Cleo herself, for the things she says. */
export const CleoFace = () => <View style={s.face}><View style={{ marginTop: 1, marginLeft: -6 }}><Svg xml={person({ ...CLEO, board: 0 })} w={52} h={68} /></View></View>;

/* ---- stars, guests and ideas ---- */
const STAR = 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.2L12 18l-6.4 3.500L7 14.3l-5.300-5 7.2-.9z';
const OneStar = ({ on, size }: { on: boolean; size: number }) => <Svg w={size} h={size} xml={`<svg viewBox="0 0 24 24" fill="${on ? '#FFD23F' : '#fff'}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"><path d="${STAR}"/></svg>`} />;
/** A row of five. With `pick` it's a question, without it's an answer. */
export function Stars({ n, pick, big }: { n: number; pick?: (n: number) => void; big?: boolean }) {
  if (!pick) return <View style={{ flexDirection: 'row', gap: 2, alignSelf: 'flex-start' }} accessible accessibilityRole="image" accessibilityLabel={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <OneStar key={i} on={i <= Math.round(n)} size={big ? 34 : 20} />)}</View>;
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', maxWidth: 320, width: '100%', alignSelf: 'center', marginVertical: 10 }} accessibilityRole="radiogroup" accessibilityLabel="Stars">{[1, 2, 3, 4, 5].map((i) => <Pressable key={i} onPress={() => pick(i)} accessibilityRole="radio" accessibilityState={{ checked: n === i }} accessibilityLabel={i === 1 ? '1 star' : `${i} stars`}
    style={({ pressed }) => ({ width: 56, height: 56, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.88 : 1 }] })}><OneStar on={i <= n} size={46} /></Pressable>)}</View>;
}
/** A guest's photo, or a drawn person until there is one. */
export const Portrait = ({ photo, name, id, big }: { photo: string; name: string; id: number; big?: boolean }) => { const w = big ? 120 : 56; return <View style={[st.portrait, { width: w, height: w, borderRadius: w / 2 }, big && { borderWidth: 3.5, marginBottom: 12 }]}>
  {photo ? <Image source={{ uri: photoUrl(photo, !big) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityLabel={name} /> : <View style={{ marginLeft: big ? -10 : -6, marginTop: 2 }}><Svg xml={person(lookFor(id + 5000))} w={w * 1.1} h={w * 1.43} /></View>}</View>; };
/** The share buttons, two to a line. */
export const Sites = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 12 }}>{Children.map(children, (x) => x && <View style={{ flexGrow: 1, flexBasis: '44%', flexDirection: 'row' }}>{x}</View>)}</View>;
/** Leaves Cleo, for the phone's browser or that site's own app. */
export const OutLink = ({ href, children }: { href: string; children: ReactNode }) => <Pressable style={s.tap} hitSlop={6} onPress={() => Linking.openURL(href).catch(() => toast("Can't open that link"))} accessibilityRole="link"><Text style={[s.body, s.link]}>{children}</Text></Pressable>;
/** Someone's suggestion as a sticky note. */
export const IdeaCard = ({ text }: { text: string }) => <View style={{ marginHorizontal: 6, marginBottom: 16 }}><Shade /><View style={st.idea}><Text style={{ fontFamily: LOUD, color: INK, textAlign: 'center', letterSpacing: 0.6, fontSize: text.length > 90 ? 25 : text.length > 45 ? 31 : 38, lineHeight: text.length > 90 ? 29 : text.length > 45 ? 36 : 43 }}>{text}</Text></View></View>;
/** The next card, peeking out from under this one. */
export const Pile = ({ more, children }: { more: boolean; children: ReactNode }) => <View>{more && <View style={st.behind} />}{children}</View>;
/** How many swiped right, as a bar with the number in it. */
export const Votes = ({ up, down }: { up: number; down: number }) => { const all = up + down; return <View style={st.votes} accessible accessibilityLabel={`${up} for, ${down} against`}><View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${all ? (up / all) * 100 : 0}%`, backgroundColor: c.ready, borderRightWidth: all && up ? 2.5 : 0, borderColor: INK }} /><Text style={s.tag}>{up} yes</Text><Text style={s.tag}>{down} no</Text></View>; };

/* ---- playful ---- */
export const Stamps = ({ list }: { list: Stamp[] }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 }}>{list.map((x, i) => <View key={x.key} style={{ width: '33.3%', alignItems: 'center', paddingHorizontal: 4 }} accessible accessibilityLabel={`${x.title}: ${x.got ? 'got it' : x.how}`}>
  <View style={[st.stamp, x.got ? { borderStyle: 'solid', borderColor: INK, backgroundColor: i % 3 === 2 ? '#FFD23F' : i % 2 ? c.trouble : c.ready, transform: [{ rotate: `${[-6, 4, -3, 7, -5, 3][i % 6]}deg` }] } : null]}><Text style={{ fontFamily: LOUD, fontSize: 26, color: x.got ? INK : c.mute }}>{x.got ? '★' : i + 1}</Text></View>
  <Text style={[s.tag, { textAlign: 'center' }]}>{x.title}</Text><Text style={[s.small, { textAlign: 'center', fontSize: 13, lineHeight: 16 }]}>{x.got ? 'Got it' : x.how}</Text></View>)}</View>;
export const Swatches = ({ label, list, on, pick }: { label: string; list: string[]; on: string; pick: (c: string) => void }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>{list.map((x, i) => <Pressable key={x} onPress={() => pick(x)} accessibilityRole="radio" accessibilityLabel={`${label} ${i + 1}`} accessibilityState={{ selected: on === x, checked: on === x }}
  style={{ padding: 3, borderRadius: 30, borderWidth: 3, borderColor: on === x ? INK : 'transparent' }}><View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 2.5, borderColor: INK, backgroundColor: x }} /></Pressable>)}</View>;
/** The avatar being edited, on its own little stage. It hops each time something changes. */
export function Mirror({ look, mood = 'happy' }: { look: Look; mood?: Mood }) {
  const y = useSharedValue(0);
  const now = JSON.stringify(look);
  useEffect(() => { if (!isCalm()) y.value = withSequence(withTiming(-26, { duration: 130 }), withSpring(0, { damping: 9, stiffness: 260 })); }, [now, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { scale: 1.8 }] }));
  return <View style={st.mirror}><View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 56, backgroundColor: c.lead, borderTopWidth: 4, borderColor: INK }} /><Animated.View style={[{ position: 'absolute', bottom: 22, alignSelf: 'center', transformOrigin: '50% 100%' }, style]}><Figure look={look} mood={mood} arms="wave" /></Animated.View></View>;
}
const SHOUTS = ['WOW', 'YES', 'BOOM', 'WOO', 'HEY', 'MORE'];
function Shout({ x, text }: { x: number; text: string }) {
  const t = useSharedValue(0);
  useEffect(() => { t.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }); }, [t]);
  const style = useAnimatedStyle(() => ({ opacity: 1 - t.value ** 3, transform: [{ translateY: -130 * t.value }, { scale: Math.min(1.1, 0.4 + t.value * 3) }, { rotate: `${-8 + 6 * t.value}deg` }] }));
  return <Animated.View pointerEvents="none" style={[st.shout, { left: `${x}%` }, style]}><Text style={{ fontFamily: LOUD, fontSize: 28, color: INK }}>{text}!</Text></Animated.View>;
}
/** Tap as fast as you like. Taps are gathered up and sent together, so a loud room doesn't mean a thousand requests. */
export function CheerBtn({ total, left, send }: { total: number; left: number; send: (n: number) => Promise<unknown> }) {
  const [shouts, setShouts] = useState<{ id: number; x: number; text: string }[]>([]);
  const [taps, setTaps] = useState(0);
  const [down, setDown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const waiting = useRef(0);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => () => clearTimeout(timer.current), []);
  const flush = () => { const n = waiting.current; waiting.current = 0; latest.current(n).finally(() => setTaps((t) => Math.max(0, t - n))); };
  const quiet = left - taps <= 0;
  const tap = () => {
    if (quiet) return;
    waiting.current++;
    setTaps(taps + 1);
    if (!isCalm()) setShouts((old) => [...old.slice(-7), { id: Date.now() + Math.random(), x: 5 + Math.random() * 65, text: SHOUTS[Math.floor(Math.random() * SHOUTS.length)] }]);
    clearTimeout(timer.current);
    if (waiting.current >= 10) flush(); else timer.current = setTimeout(flush, 700);
  };
  return <View style={{ marginTop: 14 }}>{shouts.map((x) => <Shout key={x.id} x={x.x} text={x.text} />)}
    <Pressable onPress={tap} onPressIn={() => setDown(true)} onPressOut={() => setDown(false)} disabled={quiet} accessibilityRole="button">{!down && !quiet && <Shade r={18} by={4} />}<View style={[st.cheer, quiet && { backgroundColor: c.line }, down && { transform: [{ translateX: 4 }, { translateY: 4 }] }]}><Text style={{ fontFamily: LOUD, fontSize: 34, lineHeight: 38, color: INK }}>{quiet ? "You've lost your voice" : 'Cheer!'}</Text></View></Pressable>
    <Text style={[s.body, { textAlign: 'center', marginTop: 12 }]}><Text style={{ fontFamily: fig(700) }}>{total + taps}</Text> cheers so far</Text></View>;
}
export const Peek = ({ mood = 'happy' as Mood }) => <Figure look={{ ...CLEO, board: 0 }} mood={mood} />;

const st = StyleSheet.create({
  portrait: { borderWidth: 2.5, borderColor: INK, backgroundColor: c.sand, overflow: 'hidden' },
  idea: { minHeight: 290, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#FFD23F', borderWidth: 3.5, borderColor: INK, borderRadius: 22 },
  behind: { position: 'absolute', left: 16, right: 4, top: 12, bottom: 8, backgroundColor: c.trouble, borderWidth: 3.5, borderColor: INK, borderRadius: 22, transform: [{ rotate: '3deg' }] },
  votes: { height: 28, marginTop: 6, borderWidth: 2.5, borderColor: INK, borderRadius: 9, overflow: 'hidden', backgroundColor: '#fff', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 9 },
  poster: { aspectRatio: 0.75, borderWidth: 3.5, borderColor: INK, borderRadius: 22, overflow: 'hidden' },
  sticker: { position: 'absolute', left: 9, top: 9, backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 4, transform: [{ rotate: '-3deg' }] },
  stickerText: { fontFamily: fig(800), fontSize: 14, lineHeight: 17, color: INK },
  plate: { position: 'absolute', left: 9, right: 9, bottom: 9, backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 8, transform: [{ rotate: '-1.2deg' }] },
  alarm: { flexDirection: 'row', gap: 10, borderWidth: 3.5, borderColor: INK, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12 },
  call: { minHeight: 44, justifyContent: 'center', borderWidth: 3, borderColor: INK, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 12 },
  tick: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: INK, borderRadius: 10, backgroundColor: '#fff' },
  whole: { width: '100%', maxHeight: 520, borderWidth: 3.5, borderColor: INK, borderRadius: 18, backgroundColor: c.paper, marginBottom: 10 },
  logo: { borderWidth: 2, borderColor: INK, borderRadius: 12, backgroundColor: '#fff', padding: 10, minHeight: 60, alignItems: 'center', justifyContent: 'center' },
  snap: { backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 6, padding: 7 },
  love: { position: 'absolute', right: -6, top: -8, backgroundColor: '#fff', borderWidth: 2, borderColor: INK, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  said: { marginTop: 3, backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 18, borderTopLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 9 },
  stamp: { width: 66, height: 66, borderRadius: 33, borderWidth: 3, borderStyle: 'dashed', borderColor: c.mute, alignItems: 'center', justifyContent: 'center', marginBottom: 6, backgroundColor: c.paper },
  mirror: { height: 290, borderWidth: 3.5, borderColor: INK, borderRadius: 18, overflow: 'hidden', backgroundColor: c.sand },
  cheer: { minHeight: 76, alignItems: 'center', justifyContent: 'center', borderWidth: 3.5, borderColor: INK, borderRadius: 18, backgroundColor: c.trouble },
  shout: { position: 'absolute', bottom: 60, zIndex: 3, backgroundColor: '#fff', borderWidth: 2.5, borderColor: INK, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
});
