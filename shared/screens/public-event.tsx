'use client';
import { useParam } from '@/lib/route';
import { GuestEvent } from '../parts/guest-event';

export default function Page() {
  return <GuestEvent slug={useParam('slug')} />;
}
