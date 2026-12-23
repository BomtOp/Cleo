import { plural } from '@cleo/shared';
import { useEffect, useState } from 'react';
import { Nums } from '@/components/ui';

/** Days, hours and minutes to go. Seconds only when it's close enough to feel them. */
export function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.floor((+new Date(to) - now) / 1000));
  const close = left < 86400;
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), close ? 1000 : 30000); return () => clearInterval(t); }, [close]);
  if (!left) return null;
  const [d, h, m, s] = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  const word = (n: number, one: string): [number, string] => [n, plural(n, one).replace(/^\d+ /, '')];
  return <Nums items={close ? [word(h, 'hour'), word(m, 'minute'), word(s, 'second')] : [word(d, 'day'), word(h, 'hour'), word(m, 'minute')]} />;
}
