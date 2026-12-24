'use client';
import { Calendar } from './calendar';
import { useId } from '@/lib/route';

export default function EventCalendar() { return <Calendar event={useId()} />; }
