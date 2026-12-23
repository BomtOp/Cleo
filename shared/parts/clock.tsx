import { useEffect, useState } from 'react';

/** Minutes and seconds until something, or null once it has passed. */
export function useClock(to: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!to) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [to]);
  if (!to) return null;
  const left = Math.floor((+new Date(to) - now) / 1000);
  return left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : null;
}
