import { INK, minutes, status, type Task, time, timeFull, tokens } from '@cleo/shared';
import { Pressable, Text, View } from 'react-native';
import { clamp } from '@/lib/spring';
import { SlideBar } from './slide-bar';
import { s, Tag } from './ui';

const c = tokens.color;
const ms = (t: string) => +new Date(t);
/** One job on the timeline. Slide it to try a different time. */
export function JobBar({ t, start, range, move, can, on, choose, set }: { t: Task; start: number; range: number; move: number; can: boolean; on: boolean; choose: () => void; set: (m: number) => void }) {
  const base = (ms(t.starts_at) - start) / 6e4;
  const width = minutes(t.starts_at, t.ends_at);
  const canMove = can && ['draft', 'ready', 'assigned', 'accepted', 'blocked', 'reopened'].includes(t.status);
  const [is, word] = status('task', t.status);
  const now = (Date.now() - start) / 6e4;
  const at = new Date(ms(t.starts_at) + move * 6e4);
  const pct = (n: number) => `${(n / range) * 100}%` as const;
  return (
    <View style={{ borderTopWidth: 2, borderColor: c.line, paddingTop: 10, paddingBottom: 6 }}>
      <Pressable style={{ flexDirection: 'row', gap: 10 }} onPress={choose} accessibilityRole="button" accessibilityState={{ expanded: on }}>
        <Text style={[s.bold, { width: 44 }]}>{time(at)}</Text>
        <View style={{ flex: 1 }}><Text style={[s.bold, s.link]}>{t.title}</Text><Text style={s.small}>{[t.team, t.people_needed ? `${t.people_yes} of ${t.people_needed} people` : 'Milestone'].filter(Boolean).join(', ')}</Text></View>
        <Tag is={move ? (move > 0 ? 'bad' : 'ok') : is}>{move ? `${Math.abs(move)} min ${move > 0 ? 'later' : 'earlier'}` : word}</Tag>
      </Pressable>
      <SlideBar at={(base + move) / range} size={width / range} can={canMove} style={{ height: 48, marginTop: 2 }} block={{ height: 48, paddingVertical: 8 }} tap={choose} label={`${t.title} start time`} say={timeFull(at)}
        slide={(x) => set(clamp(Math.round((x * range - base) / 5) * 5, -base, range))} nudge={(by) => canMove && set(Math.max(-base, move + by * 5))}
        behind={<><View style={{ position: 'absolute', left: 0, right: 0, top: 22, height: 4, borderRadius: 4, backgroundColor: c.line }} />
          {!!move && <View style={{ position: 'absolute', top: 8, height: 32, left: pct(base), width: pct(width), borderWidth: 2.5, borderStyle: 'dashed', borderColor: INK, borderRadius: 10, opacity: 0.55 }} />}
          {now > 0 && now < range && <View style={{ position: 'absolute', top: 2, bottom: 2, left: pct(now), width: 3, borderRadius: 3, backgroundColor: INK }} />}</>}>
        <View style={{ height: 32, borderWidth: 2.5, borderColor: INK, borderRadius: 10, backgroundColor: move > 0 || is === 'bad' ? c.trouble : is === 'ok' ? c.ready : '#fff' }} />
      </SlideBar>
    </View>
  );
}
