/** The phone app's building blocks: the same names and props as the website's, so screens can be shared. */
import { type Look, mark, type Mood, person, pixel, type Status, tokens, useLook } from '@cleo/shared';
import { useId as useReactId, Children, createContext, Fragment, isValidElement, memo, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, PanResponder, Pressable, ScrollView, type StyleProp, StyleSheet, Text, TextInput, type TextStyle, View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import useSWR from 'swr';
import { photoUrl, site } from '@/lib/data';
import { open } from '@/lib/route';
import { getToken, keep } from '@/lib/store';

const c = tokens.color;
export const LOUD = 'Bangers_400Regular';
export const fig = (w: 500 | 600 | 700 | 800 = 500) => ({ 500: 'Figtree_500Medium', 600: 'Figtree_600SemiBold', 700: 'Figtree_700Bold', 800: 'Figtree_800ExtraBold' })[w];

/* ---- drawings ---- */
/** The shared drawings carry web-only classes and styles; the phone's SVG reader doesn't want them. */
const clean = (xml: string) => xml.replace(/ (class|style|aria-hidden)="[^"]*"/g, '');
export const Svg = memo(function Svg({ xml, w, h }: { xml: string; w: number; h: number }) {
  return <SvgXml xml={useMemo(() => clean(xml), [xml])} width={w} height={h} style={{ overflow: 'visible' }} />;
});
export const Mark = ({ is, size = 20 }: { is: Status; size?: number }) => <Svg xml={mark(is)} w={size} h={size} />;
/** The printed dots in the sky, fading out towards the left. */
export const Dots = memo(function Dots({ w, h }: { w: number; h: number }) {
  const xml = useMemo(() => {
    let dots = '';
    for (let y = 9; y < h; y += 18) for (let x = 9; x < w; x += 18) { const o = (x / w) * 1.5 - 0.35 - (y / h) * 0.75; if (o > 0.05) dots += `<circle cx="${x}" cy="${y}" r="3" opacity="${Math.min(1, o).toFixed(2)}"/>`; }
    return `<svg viewBox="0 0 ${w} ${h}" fill="${c.sand}">${dots}</svg>`;
  }, [w, h]);
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}><SvgXml xml={xml} width={w} height={h} /></View>;
});
export type Arms = 'down' | 'wave' | 'cheer';
const pose = (xml: string, arms: Arms) => {
  const up = (name: string, x: number, by: number, s: string) => s.replace(`<g class="arm ${name}"`, `<g transform="rotate(${by} ${x} 82)"`);
  return arms === 'down' ? xml : up('aR', 67, -118, arms === 'cheer' ? up('aL', 33, 118, xml) : xml);
};
export const Figure = memo(function Figure({ look, mood = 'happy', arms = 'down' }: { look: Look; mood?: Mood; arms?: Arms }) {
  return <Svg xml={pose(person(look, mood), arms)} w={100} h={130} />;
});
/** Their own photo if they've added one, otherwise their character. */
export function Face({ id, photo }: { id: number; photo?: string }) {
  const look = useLook(id);
  return <View style={s.face}>{photo ? <Image source={{ uri: photoUrl(photo, true) }} style={{ width: '100%', height: '100%' }} /> : <View style={{ marginTop: 1, marginLeft: -6 }}><Svg xml={person(look)} w={52} h={68} /></View>}</View>;
}
export const Walker = ({ colour, step = 0 }: { colour: string; step?: number }) => <Svg xml={pixel(colour).split('</svg>')[step] + '</svg>'} w={33} h={48} />;

/* ---- text ---- */
/** On a phone every word has to sit inside a Text. This says how loose words look here, and whether we're already inside one. */
const Words = createContext<{ style: StyleProp<TextStyle>; inside: boolean }>({ style: null, inside: false });
type Kids = { children?: ReactNode };
const flat = (children: ReactNode): ReactNode[] => Children.toArray(children).flatMap((x) => (isValidElement<Kids>(x) && x.type === Fragment ? flat(x.props.children) : [x]));
const isWord = (x: ReactNode) => typeof x === 'string' || typeof x === 'number';
const isInline = (x: ReactNode) => isWord(x) || (isValidElement(x) && INLINE.has(x.type));

/** Gather loose words, and anything that belongs in a sentence with them, into Texts. Everything else is left alone. */
function Loose({ children, style }: Kids & { style?: StyleProp<TextStyle> }) {
  const outer = useContext(Words);
  const look = style ?? outer.style ?? s.body;
  const out: ReactNode[] = [];
  let run: ReactNode[] = [];
  const end = () => {
    if (run.some((x) => isWord(x) && String(x).trim())) out.push(<Words.Provider key={`w${out.length}`} value={{ style: look, inside: true }}><Text style={look}>{run}</Text></Words.Provider>);
    else out.push(...run.filter((x) => !isWord(x)));
    run = [];
  };
  for (const x of flat(children)) {
    if (isInline(x)) run.push(x);
    else { end(); out.push(x); }
  }
  end();
  return <Words.Provider value={{ style: look, inside: false }}>{out}</Words.Provider>;
}
const Para = ({ children, style, gap }: Kids & { style: StyleProp<TextStyle>; gap?: number }) => <View style={{ marginTop: gap }}><Loose style={style}>{children}</Loose></View>;
const Inline = ({ children, style }: Kids & { style: StyleProp<TextStyle> }) => {
  const { inside, style: outer } = useContext(Words);
  return <Text style={[inside ? null : outer ?? s.body, style]}>{children}</Text>;
};
export const Big = ({ children }: Kids) => <Para style={s.big}>{children}</Para>;
export const P = ({ children }: Kids) => <Para style={s.body}>{children}</Para>;
/** A longer piece someone wrote, with its paragraphs kept apart. */
export const Passage = ({ text }: { text: string }) => <View style={{ gap: 12 }}>{text.split(/\n\s*\n/).map((t, i) => <Text key={i} style={s.body}>{t}</Text>)}</View>;
export const Small = ({ children }: Kids) => <Para style={s.small} gap={8}>{children}</Para>;
export const None = ({ children }: Kids) => <Para style={s.none}>{children}</Para>;
export const H2 = ({ children }: Kids) => <View style={{ marginTop: 20, marginBottom: 8 }} accessibilityRole="header"><Loose style={s.h2}>{children}</Loose></View>;
export const B = ({ children }: Kids) => <Inline style={{ fontFamily: fig(700) }}>{children}</Inline>;
export const Br = () => <Text>{'\n'}</Text>;
export const Time = ({ children }: Kids) => <Inline style={{ fontFamily: fig(700), fontVariant: ['tabular-nums'] }}>{children}</Inline>;
export const Marked = ({ text }: { text: string }) => <Inline style={null}>{text.split(/\[\[|\]\]/).map((x, i) => (i % 2 ? <Text key={i} style={{ backgroundColor: c.sand, fontFamily: fig(700) }}>{x}</Text> : x))}</Inline>;
export const TextLink = ({ href, children }: { href: string; children: ReactNode }) => <Tap onPress={() => open(href)} role="link">{children}</Tap>;
export const TextBtn = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <Tap onPress={onClick} role="button">{children}</Tap>;
/** Underlined words you can press. On its own it's a full-size target; in a sentence it's part of the sentence. */
function Tap({ onPress, role, children }: { onPress: () => void; role: 'link' | 'button'; children: ReactNode }) {
  const { inside } = useContext(Words);
  if (inside) return <Text style={s.link} onPress={onPress} accessibilityRole={role}>{children}</Text>;
  return <Pressable style={s.tap} hitSlop={6} onPress={onPress} accessibilityRole={role}><Text style={[s.body, s.link]}>{children}</Text></Pressable>;
}
export const NameLink = ({ href, children }: { href: string; children: ReactNode }) => <NameBtn onClick={() => open(href)}>{children}</NameBtn>;
export const NameBtn = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => {
  const { inside } = useContext(Words);
  if (inside) return <Text style={s.link} onPress={onClick} accessibilityRole="button">{children}</Text>;
  return <Pressable hitSlop={12} onPress={onClick} accessibilityRole="button"><Text style={[s.body, s.link]}>{children}</Text></Pressable>;
};
const INLINE = new Set<unknown>([B, Br, Time, Marked, TextLink, TextBtn, NameLink, NameBtn]);

/* ---- layout ---- */
export const Panel = ({ title, children }: { title?: ReactNode; children: ReactNode; side?: boolean }) => (
  <Card>{!!title && <View style={{ marginBottom: 8 }} accessibilityRole="header"><Loose style={s.h2}>{title}</Loose></View>}<Loose>{children}</Loose></Card>
);
/** White, outlined, with a hard shadow. The shadow is a second shape because phones only draw soft ones. */
export const Card = ({ children, style }: Kids & { style?: StyleProp<ViewStyle> }) => <View><View style={[s.under, { borderRadius: tokens.radius.card, top: 5, left: 5, right: -5, bottom: -5 }]} /><View style={[s.card, style]}>{children}</View></View>;
export const Stack = ({ children }: Kids & { side?: boolean }) => <View style={{ gap: 24 }}>{children}</View>;
export const Group = ({ children }: Kids) => <View><Loose>{children}</Loose></View>;
/** Side by side, unless they hold dates, which need the whole width of a phone. */
export const Pair = ({ children }: Kids) => {
  const list = flat(children);
  const tall = list.some((x) => isValidElement<{ type?: string }>(x) && x.props.type === 'datetime-local');
  return <View style={tall ? null : { flexDirection: 'row', gap: 12 }}>{list.map((x, i) => <View key={i} style={tall ? null : { flex: 1 }}>{x}</View>)}</View>;
};
export const Links = ({ children }: Kids) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18 }}>{children}</View>;
export const Flex = ({ children }: Kids) => {
  const list = flat(children).filter((x) => typeof x !== 'string' || x.trim());
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>{list.map((x, i) => <View key={i} style={i ? { flexShrink: 0 } : { flex: 1 }}><Loose>{x}</Loose></View>)}</View>;
};
export const Word = ({ children }: Kids) => <Loose style={s.tag}>{children}</Loose>;
export const Tag = ({ is, children }: { is: Status; children: ReactNode }) => <View style={s.tagRow}><Mark is={is} /><Loose style={s.tag}>{children}</Loose></View>;
export const Sk = () => <View style={{ height: 16, borderRadius: 9, backgroundColor: c.line, marginVertical: 6 }} />;

export const Rows = ({ children }: Kids) => <View>{flat(children).map((x, i) => <View key={i} style={i ? s.rule : null}>{x}</View>)}</View>;
/** One line in a list: an optional time or face, a name, a detail, and what's at the end. */
export function Row({ lead, title, detail, end, later, children }: { lead?: ReactNode; title: ReactNode; detail?: ReactNode; end?: ReactNode; later?: boolean; children?: ReactNode }) {
  return (
    <View style={{ paddingVertical: 11, opacity: later ? 0.5 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {!!lead && <View style={{ minWidth: 44 }}><Loose style={s.bold}>{lead}</Loose></View>}
        <View style={{ flex: 1 }}><Loose style={s.bold}>{title}</Loose>{!!detail && <Loose style={s.small}>{detail}</Loose>}</View>
        {!!end && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: '48%', flexWrap: 'wrap', justifyContent: 'flex-end' }}><Loose style={s.tag}>{end}</Loose></View>}
      </View>
      {flat(children).length > 0 && <View style={{ marginTop: 4, gap: 4 }}><Loose>{children}</Loose></View>}
    </View>
  );
}
export const Why = ({ items }: { items: [Status, ReactNode][] }) => <View style={{ gap: 8, marginTop: 10 }}>{items.map(([is, t], i) => <Said key={i} is={is} style={s.semi}>{t}</Said>)}</View>;
const Said = ({ is, children, style = s.bold }: Kids & { is: Status; style?: StyleProp<TextStyle> }) => <View style={{ flexDirection: 'row', gap: 9 }}><Mark is={is} /><View style={{ flex: 1 }}><Loose style={style}>{children}</Loose></View></View>;
export const Oops = ({ children }: Kids) => (children ? <View style={{ marginTop: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite"><Said is="bad">{children}</Said></View> : null);
export const Good = ({ children }: Kids) => <View style={{ marginTop: 8 }} accessibilityLiveRegion="polite"><Said is="ok">{children}</Said></View>;
export const Nums = ({ items }: { items: [string | number, string][] }) => <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12 }}>{items.map(([n, t]) => <View key={t} style={{ flex: 1 }}><Text style={s.h2}>{n}</Text><Text style={[s.small, { color: c.ink }]}>{t}</Text></View>)}</View>;
export const Meter = ({ part, of, label }: { part: number; of: number; label: string }) => (
  <View style={s.meter} accessible accessibilityRole="progressbar" accessibilityLabel={label}><View style={{ width: `${Math.min(100, of ? (part / of) * 100 : 0)}%`, height: '100%', backgroundColor: part > of ? c.trouble : c.ready, borderRightWidth: 2.5, borderColor: c.ink }} /></View>
);
export const MonthGrid = ({ blanks, days, choose }: { blanks: number; days: { n: number; kind: string; today: boolean; count?: number; on?: boolean }[]; choose?: (n: number) => void }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <Text key={i} style={[s.day, s.small]}>{d}</Text>)}
    {Array.from({ length: blanks }, (_, i) => <View key={`b${i}`} style={s.day} />)}
    {days.map((d) => <Pressable key={d.n} style={s.day} disabled={!choose} onPress={() => choose?.(d.n)} accessibilityRole={choose ? 'button' : undefined}>
      <View style={[s.dayIn, d.kind === 'ev' && { backgroundColor: c.ready, borderColor: c.ink }, d.kind === 'due' && { backgroundColor: c.trouble, borderRadius: 20 }, d.kind === 'ac' && { backgroundColor: c.sand }, (d.today || d.on) && { borderColor: c.ink }, d.on && { borderWidth: 4 }]}><Text style={s.tag}>{d.n}</Text></View></Pressable>)}
  </View>
);
/** A chart of who answers to whom. A card folds away the people under it. */
export const Tree = ({ children }: Kids) => <View style={{ gap: 12 }}>{children}</View>;
export function Branch({ card, under, children }: { card: ReactNode; under: number; wide?: boolean; children?: ReactNode }) {
  const [on, set] = useState(true);
  return <View>
    <View style={{ borderWidth: 2.5, borderColor: c.ink, borderRadius: tokens.radius.button, backgroundColor: '#fff', paddingHorizontal: 12 }}>{card}</View>
    {!!under && <><Pressable style={{ minHeight: 44, justifyContent: 'center', marginLeft: 14 }} onPress={() => set(!on)} accessibilityRole="button" accessibilityState={{ expanded: on }}><Text style={s.small}>{`${on ? '−' : '+'} ${under === 1 ? '1 place' : `${under} places`} under them`}</Text></Pressable>
      {on && <View style={{ marginLeft: 12, paddingLeft: 12, borderLeftWidth: 3, borderColor: c.ink, gap: 12 }}>{children}</View>}</>}
  </View>;
}

/* ---- things to press ---- */
type BtnProps = { go?: boolean | null | 0; small?: boolean; href?: string; busy?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode };
/** `go` is orange. Use it once per screen, for the next thing to do. Pressing pushes it into its own shadow. */
export function Btn({ go, small, href, busy, disabled, onClick, children }: BtnProps) {
  const [down, setDown] = useState(false);
  return (
    <Pressable style={small ? { flexShrink: 1, minWidth: 104 } : { flex: 1 }} disabled={disabled || busy} onPressIn={() => setDown(true)} onPressOut={() => setDown(false)} onPress={() => (href ? open(href) : onClick?.())}
      accessibilityRole={href ? 'link' : 'button'} accessibilityState={{ disabled: !!disabled, busy: !!busy }}>
      {!disabled && !down && <View style={[s.under, { borderRadius: tokens.radius.button, top: 4, left: 4, right: -4, bottom: -4 }]} />}
      <View style={[s.btn, !!go && { backgroundColor: c.lead }, (disabled || busy) && { backgroundColor: c.line }, down && { transform: [{ translateX: 4 }, { translateY: 4 }] }]}>
        {busy ? <ActivityIndicator color={c.ink} accessibilityLabel="One moment" /> : <Text style={s.btnText}>{children}</Text>}
      </View>
    </Pressable>
  );
}
export const Acts = ({ children }: Kids) => { const list = flat(children); return list.length ? <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>{list}</View> : null; };

export function Pick({ on, wide, children, note, end, onClick }: { on: boolean; wide?: boolean; note?: ReactNode; end?: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <Pressable style={({ pressed }) => [s.pick, wide ? { width: '100%' } : { flexGrow: 1, flexBasis: '46%' }, (on || pressed) && { backgroundColor: c.sand }]} onPress={onClick} accessibilityRole="radio" accessibilityState={{ checked: on, selected: on }}>
      <View style={s.radio}>{on && <View style={{ width: 9, height: 9, borderRadius: 9, backgroundColor: c.ink }} />}</View>
      <View style={{ flex: 1 }}><Loose style={s.bold}>{children}</Loose>{!!note && <Loose style={s.small}>{note}</Loose>}</View>{end}
    </Pressable>
  );
}
export const Picks = ({ children }: Kids) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>{children}</View>;
export const Switch = ({ on, set, children, note, disabled }: { on: boolean; set: (v: boolean) => void; children: ReactNode; note?: ReactNode; disabled?: boolean }) => (
  <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, opacity: disabled ? 0.5 : 1 }} disabled={disabled} onPress={() => set(!on)} accessibilityRole="switch" accessibilityState={{ checked: on, disabled }}>
    <View style={{ flex: 1 }}><Loose style={s.bold}>{children}</Loose>{!!note && <Loose style={s.small}>{note}</Loose>}</View>
    <View style={[s.track, on && { backgroundColor: c.ready }]}><View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c.ink, transform: [{ translateX: on ? 24 : 0 }] }} /></View>
  </Pressable>
);
export const Chips = ({ list, on, flip }: { list: string[]; on: string[]; flip: (t: string) => void }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>{list.map((t) => (
  <Pressable key={t} style={[s.chip, on.includes(t) && { backgroundColor: c.ready }]} onPress={() => flip(t)} accessibilityRole="button" accessibilityState={{ selected: on.includes(t) }}><Text style={s.bold}>{t}</Text></Pressable>))}</View>;
/** Extra controls that most visits don't need. */
export function More({ label, children }: { label: string; children: ReactNode }) {
  const [on, set] = useState(false);
  return (
    <View style={[s.rule, { marginTop: 12 }]}>
      <Pressable style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center' }} onPress={() => set(!on)} accessibilityRole="button" accessibilityState={{ expanded: on }}><Text style={{ fontFamily: fig(800), fontSize: 22, width: 24, color: c.ink }}>{on ? '−' : '+'}</Text><Text style={[s.bold, { flex: 1 }]}>{label}</Text></Pressable>
      {on && <Loose>{children}</Loose>}
    </View>
  );
}
export function Slider({ label, say, min, max, step, value, set, ends }: { label: string; say: string; min: number; max: number; step: number; value: number; set: (v: number) => void; ends: [string, string] }) {
  const [w, setW] = useState(0);
  const room = Math.max(1, w - 36);
  const at = (v: number) => Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step));
  const now = useRef({ from: 0, room, value, min, max, set, at });
  Object.assign(now.current, { room, value, min, max, set, at });
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false, // the page mustn't take over half way through a slide
    onPanResponderGrant: (e) => { const n = now.current; const x = e.nativeEvent.locationX - 18; const v = n.at(n.min + (x / n.room) * (n.max - n.min)); n.from = v; n.set(v); },
    onPanResponderMove: (_, g) => { const n = now.current; const v = n.at(n.from + (g.dx / n.room) * (n.max - n.min)); if (v !== n.value) n.set(v); },
  })).current;
  return <View>
    <View style={{ height: 48, justifyContent: 'center' }} onLayout={(e) => setW(e.nativeEvent.layout.width)} {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: say }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => set(at(value + (e.nativeEvent.actionName === 'increment' ? step : -step)))}>
      <View pointerEvents="none" style={{ height: 12, borderWidth: 2.5, borderColor: c.ink, borderRadius: 9, backgroundColor: c.sand }} />
      <View pointerEvents="none" style={[s.thumb, { left: max > min ? ((value - min) / (max - min)) * room : 0 }]} />
    </View>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={s.small}>{ends[0]}</Text><Text style={s.small}>{ends[1]}</Text></View>
  </View>;
}

/* ---- forms ---- */
type FormState = { submit: () => void; need: Map<string, string>; tried: boolean };
const InForm = createContext<FormState | null>(null);
/** Like the website's form: pressing the button, or the keyboard's own, sends it once every needed field is filled in. */
export function Form({ panel, submit, children }: { panel?: boolean; submit: () => void; children: ReactNode }) {
  const need = useRef(new Map<string, string>()).current;
  const [tried, setTried] = useState(false);
  const send = () => { if ([...need.values()].some((v) => !v.trim())) return setTried(true); setTried(false); submit(); };
  const body = <InForm.Provider value={{ submit: send, need, tried }}><Loose>{children}</Loose></InForm.Provider>;
  return panel ? <Card>{body}</Card> : <View>{body}</View>;
}
export function Submit(p: { go?: boolean; busy?: boolean; disabled?: boolean; children: ReactNode }) {
  const form = useContext(InForm);
  return <Btn {...p} onClick={() => form?.submit()} />;
}
type FieldProps = { label: string; hint?: string; error?: string; value: string | number; set: (v: string) => void; type?: string; area?: boolean; options?: [string | number, string][];
  placeholder?: string; min?: string | number; max?: string | number; minLength?: number; maxLength?: number; required?: boolean; autoComplete?: string; inputMode?: 'numeric' };
export function Field({ label, hint, error, value, set, area, options, type = 'text', placeholder, maxLength, required, autoComplete, inputMode }: FieldProps) {
  const form = useContext(InForm);
  const id = useReactId();
  if (form) { if (required) form.need.set(id, String(value)); else form.need.delete(id); }
  const wrong = error ?? (form?.tried && required && !String(value).trim() ? 'This one is needed.' : undefined);
  const [choosing, choose] = useState(false);
  const look = [s.input, !!wrong && { backgroundColor: '#FFF0F7' }];
  const secret = type === 'password';
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={s.bold}>{label}</Text>
      {options || type === 'datetime-local' ? <Pressable style={[...look, { justifyContent: 'space-between', flexDirection: 'row', alignItems: 'center' }]} onPress={() => choose(true)} accessibilityRole="button" accessibilityLabel={label}>
        <Text style={[s.semi, { flex: 1 }]} numberOfLines={1}>{options ? options.find(([v]) => String(v) === String(value))?.[1] ?? 'Choose' : sayMoment(String(value))}</Text><Text style={s.bold}>▾</Text></Pressable>
        : <TextInput style={[...look, area && { minHeight: 96, paddingVertical: 12, textAlignVertical: 'top' }]} value={String(value)} onChangeText={set} multiline={area} placeholder={placeholder} placeholderTextColor={c.mute} maxLength={maxLength} accessibilityLabel={label}
          secureTextEntry={secret} autoCapitalize={secret || type === 'email' || autoComplete === 'off' ? 'none' : 'sentences'} autoCorrect={!secret && type !== 'email' && autoComplete !== 'off'} autoComplete={autoComplete as 'email' | undefined}
          keyboardType={type === 'email' ? 'email-address' : type === 'number' || inputMode === 'numeric' ? 'numeric' : 'default'} returnKeyType={form && !area ? 'done' : undefined} onSubmitEditing={() => !area && form?.submit()} />}
      {!!hint && <Text style={[s.small, { marginTop: 4 }]}>{hint}</Text>}
      <Oops>{wrong}</Oops>
      {choosing && (options ? <Sheet title={label} close={() => choose(false)}><Picks>{options.map(([v, t]) => <Pick key={v} wide on={String(v) === String(value)} onClick={() => { set(String(v)); choose(false); }}>{t}</Pick>)}</Picks></Sheet>
        : <Moment title={label} value={String(value)} set={set} close={() => choose(false)} />)}
    </View>
  );
}

/** A card that comes up from the bottom, for choosing from a list or picking a time. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <Modal transparent animationType="slide" onRequestClose={close}>
      <Pressable style={{ flex: 1, backgroundColor: '#1B183066' }} onPress={close} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={s.sheet}><ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}><Text style={s.h2} accessibilityRole="header">{title}</Text>{children}</ScrollView></View>
    </Modal>
  );
}
const pad = (n: number) => String(n).padStart(2, '0');
const sayMoment = (v: string) => (valid(v) ? new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'Pick a time');
/** Day first, then hour and minute in steps you can tap. */
function Moment({ title, value, set, close }: { title: string; value: string; set: (v: string) => void; close: () => void }) {
  const [d, setD] = useState(() => new Date(valid(value) ? value : Date.now()));
  const change = (f: (x: Date) => void) => setD((old) => { const x = new Date(old); f(x); return x; });
  const start = new Date(d.getFullYear(), d.getMonth(), 1);
  const count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const step = (label: string, text: string, by: (n: number) => void) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}><Btn small onClick={() => by(-1)}>−</Btn><Text style={[s.big, { flex: 1, textAlign: 'center' }]} accessibilityLabel={`${label} ${text}`}>{text}</Text><Btn small onClick={() => by(1)}>+</Btn></View>;
  return (
    <Sheet title={title} close={close}>
      {step('Month', d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), (n) => change((x) => { const day = x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + n); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); }))}
      <View style={{ height: 10 }} />
      <MonthGrid blanks={(start.getDay() + 6) % 7} days={Array.from({ length: count }, (_, i) => ({ n: i + 1, kind: i + 1 === d.getDate() ? 'ev' : '', today: new Date().toDateString() === new Date(d.getFullYear(), d.getMonth(), i + 1).toDateString() }))} choose={(n) => change((x) => x.setDate(n))} />
      {step('Hour', d.toLocaleTimeString('en-IN', { hour: 'numeric', hour12: true }), (n) => change((x) => x.setHours((x.getHours() + n + 24) % 24)))}
      {step('Minutes', `${pad(d.getMinutes())} minutes`, (n) => change((x) => x.setMinutes((Math.round(x.getMinutes() / 5) * 5 + n * 5 + 60) % 60)))}
      <Acts><Btn small onClick={close}>Cancel</Btn><Btn go onClick={() => { set(toLocal(d)); close(); }}>Use this time</Btn></Acts>
    </Sheet>
  );
}

/** The ticket's QR is kept on the phone, so it still opens at a gate with no signal. */
export function Qr({ code }: { code: string }) {
  const path = `/me/tickets/${code}/qr.svg`;
  const { data } = useSWR<string>(path, async () => {
    const r = await fetch(`${site()}/api${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!r.ok) throw new Error('No QR');
    return r.text();
  }, { onSuccess: (d) => keep(path, d) });
  return <View style={{ alignItems: 'center', marginTop: 8 }}><View style={s.qr}>{data ? <SvgXml xml={data.slice(data.indexOf('<svg'))} width={236} height={236} accessibilityLabel={`QR code for ticket ${code}`} /> : null}</View><Text style={[s.bold, { marginTop: 8 }]} selectable>{code}</Text></View>;
}

/* ---- times, as the shared forms write them: 2027-01-09T18:30 in the phone's own time zone ---- */
export const toLocal = (d: string | Date) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`; };
export const fromLocal = (v: string) => new Date(v).toISOString();
export const valid = (v: string) => !!v && !Number.isNaN(+new Date(v));

export const s = StyleSheet.create({
  body: { fontFamily: fig(500), fontSize: 16, lineHeight: 23, color: c.ink },
  semi: { fontFamily: fig(600), fontSize: 16, lineHeight: 22, color: c.ink },
  bold: { fontFamily: fig(700), fontSize: 16, lineHeight: 20, color: c.ink },
  big: { fontFamily: fig(600), fontSize: 17, lineHeight: 24, color: c.ink },
  small: { fontFamily: fig(500), fontSize: 14.5, lineHeight: 19, color: c.mute },
  none: { fontFamily: fig(600), fontSize: 16, lineHeight: 23, color: c.mute },
  tag: { fontFamily: fig(700), fontSize: 14.5, lineHeight: 19, color: c.ink },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  h1: { fontFamily: LOUD, fontSize: 46, lineHeight: 48, letterSpacing: 0.9, color: c.ink },
  h2: { fontFamily: LOUD, fontSize: 30, lineHeight: 33, letterSpacing: 0.6, color: c.ink },
  link: { fontFamily: fig(700), textDecorationLine: 'underline' },
  tap: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  card: { backgroundColor: c.card, borderWidth: 3.5, borderColor: c.ink, borderRadius: tokens.radius.card, padding: 18 },
  under: { position: 'absolute', backgroundColor: c.ink },
  rule: { borderTopWidth: 2, borderColor: c.line },
  face: { width: 44, height: 44, borderRadius: 22, borderWidth: 2.5, borderColor: c.ink, backgroundColor: c.sand, overflow: 'hidden' },
  btn: { minHeight: 54, borderWidth: 3.5, borderColor: c.ink, borderRadius: tokens.radius.button, backgroundColor: c.card, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', alignItems: 'center' },
  btnText: { fontFamily: fig(800), fontSize: 18, lineHeight: 21, color: c.ink, textAlign: 'center' },
  pick: { minHeight: 52, borderWidth: 2.5, borderColor: c.ink, borderRadius: tokens.radius.button, backgroundColor: c.card, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 9 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2.5, borderColor: c.ink, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  track: { width: 56, height: 32, borderWidth: 3, borderColor: c.ink, borderRadius: 99, backgroundColor: '#fff', padding: 3 },
  chip: { minHeight: 44, justifyContent: 'center', borderWidth: 2.5, borderColor: c.ink, borderRadius: 99, backgroundColor: '#fff', paddingHorizontal: 14 },
  thumb: { position: 'absolute', width: 36, height: 36, borderRadius: 18, borderWidth: 3.5, borderColor: c.ink, backgroundColor: '#fff' },
  input: { minHeight: 52, marginTop: 5, borderWidth: 2.5, borderColor: c.ink, borderRadius: tokens.radius.button, backgroundColor: '#fff', paddingHorizontal: 14, fontFamily: fig(600), fontSize: 16, color: c.ink },
  meter: { height: 20, borderWidth: 2.5, borderColor: c.ink, borderRadius: 9, overflow: 'hidden', backgroundColor: '#fff', marginVertical: 8 },
  day: { width: '14.28%', height: 40, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  dayIn: { width: 38, height: 34, borderRadius: 10, borderWidth: 2.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  sheet: { maxHeight: '80%', backgroundColor: c.paper, borderTopWidth: 4, borderColor: c.ink, borderTopLeftRadius: 26, borderTopRightRadius: 26, width: '100%', maxWidth: 640, alignSelf: 'center' },
  qr: { width: 260, height: 260, borderWidth: 3.5, borderColor: c.ink, borderRadius: 22, padding: 8, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
});
