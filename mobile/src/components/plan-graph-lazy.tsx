import { INK, layout, type Plan, status, time, tokens } from '@cleo/shared';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { fig, Mark } from './ui';

const c = tokens.color;
const [W, H] = [180, 76];
export type Glow = Record<number, 'bad' | 'risk'>;
/** What waits on what, left to right. Scroll it both ways. */
export function PlanGraph({ plan, chosen, choose, glow }: { plan: Plan; chosen: number | null; choose: (id: number) => void; glow: Glow }) {
  const nodes = layout(plan);
  const at = new Map(nodes.map((n) => [n.t.id, { x: n.x + 14, y: n.y + 14 }]));
  const hot = new Set(plan.critical_path);
  const [w, h] = [Math.max(...nodes.map((n) => n.x)) + W + 32, Math.max(...nodes.map((n) => n.y)) + H + 32];
  return (
    <View style={{ height: 420, borderWidth: 2.5, borderColor: INK, borderRadius: 14, backgroundColor: c.paper, overflow: 'hidden' }}>
      <ScrollView nestedScrollEnabled><ScrollView horizontal nestedScrollEnabled><View style={{ width: w, height: h }}>
        <Svg width={w} height={h} style={{ position: 'absolute' }}>{plan.links.map((l) => {
          const [a, b] = [at.get(l.before), at.get(l.after)];
          if (!a || !b) return null;
          const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x - 9, b.y + H / 2];
          const mid = (x1 + x2) / 2;
          return <Path key={`${l.before}-${l.after}`} d={`M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}M${x2 - 3} ${y2 - 6}l9 6l-9 6`} fill="none" stroke={INK} strokeWidth={hot.has(l.before) && hot.has(l.after) ? 4 : 2} strokeDasharray={l.kind === 'soft' ? '6 6' : undefined} />;
        })}</Svg>
        {nodes.map(({ t }) => {
          const [is, word] = status('task', t.status);
          const g = glow[t.id];
          const p = at.get(t.id)!;
          return <Pressable key={t.id} onPress={() => choose(t.id)} accessibilityRole="button" accessibilityLabel={`${t.title}, ${word}`} style={{ position: 'absolute', left: p.x, top: p.y, width: W, minHeight: H, justifyContent: 'center', borderWidth: t.id === chosen ? 4.5 : 2.5, borderColor: INK, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: g === 'bad' || (!g && is === 'bad') ? c.trouble : g === 'risk' ? c.sand : is === 'ok' ? '#D6EEFF' : '#fff' }}>
            <Text style={{ fontFamily: fig(700), fontSize: 14, lineHeight: 17, color: INK }} numberOfLines={2}>{t.title}</Text><View style={{ flexDirection: 'row', gap: 5, alignItems: 'center', marginTop: 3 }}><Mark is={is} size={16} /><Text style={{ fontFamily: fig(500), fontSize: 13, color: c.mute }}>{time(t.starts_at)}, {word}</Text></View></Pressable>;
        })}
      </View></ScrollView></ScrollView>
    </View>
  );
}
