'use client';
import { Calendar } from './calendar';
import { useId } from '@/lib/route';

export default function ClubCalendar() { return <Calendar club={useId()} />; }
