'use client';
import { useParams } from 'next/navigation';
import { GuestEvent } from '@/components/guest-event';

export default function Page() {
  return <GuestEvent slug={useParams<{ slug: string }>().slug} />;
}
