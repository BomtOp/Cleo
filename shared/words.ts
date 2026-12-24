/** Turning codes and timestamps into words, the same way in both apps. */
import type { Status } from './figures';

const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
const day = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
export const time = (iso: string | Date) => clock.format(new Date(iso)).replace(/\s?([ap])\.?m\.?/i, '');
export const timeFull = (iso: string | Date) => clock.format(new Date(iso)).toUpperCase();
export const date = (iso: string | Date) => day.format(new Date(iso));
export const span = (a: string, b: string) => `${time(a)} to ${timeFull(b)}`;
export const when = (iso: string) => (date(iso) === date(new Date()) ? timeFull(iso) : `${date(iso)}, ${timeFull(iso)}`);
export const minutes = (a: string | Date, b: string | Date) => Math.round((+new Date(b) - +new Date(a)) / 60000);
export const first = (name: string) => name.split(' ')[0];
export const rupees = (n: number) => '₹' + n.toLocaleString('en-IN');
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function away(iso: string, from: Date = new Date()): string {
  const m = minutes(from, iso);
  const n = Math.abs(m);
  const text = n < 1 ? 'just now' : n < 90 ? `${n} min` : n < 36 * 60 ? `${Math.round(n / 60)} hours` : plural(Math.round(n / 1440), 'day');
  return n < 1 ? text : m > 0 ? `in ${text}` : `${text} ago`;
}

/** Every status as a shape, plus a word. Colour never carries it alone. */
const TASK: Record<string, [Status, string]> = {
  draft: ['time', 'Draft'], ready: ['time', 'Needs people'], assigned: ['time', 'Asked'], accepted: ['ok', 'Staffed'],
  in_progress: ['ok', 'Under way'], blocked: ['bad', 'Stuck'], completed: ['ok', 'Done'], waived: ['ok', 'Skipped'],
  cancelled: ['time', 'Cancelled'], reopened: ['bad', 'Reopened'],
};
const SHIFT: Record<string, [Status, string]> = {
  proposed: ['time', 'Draft'], offered: ['time', 'Asked'], accepted: ['ok', 'Said yes'], active: ['ok', 'Here'], completed: ['ok', 'Finished'],
  no_show: ['bad', "Didn't come"], declined: ['bad', 'Said no'], expired: ['bad', 'No answer'], cancelled: ['time', 'Taken off'],
};
const INCIDENT: Record<string, [Status, string]> = {
  reported: ['bad', 'Reported'], triaged: ['bad', 'Confirmed'], recovery_proposed: ['bad', 'Pick a fix'], recovering: ['time', 'Fix under way'],
  escalated: ['bad', 'Needs a person'], resolved: ['ok', 'Sorted'], rejected: ['time', 'Not a problem'], duplicate: ['time', 'Already reported'],
  withdrawn: ['time', 'Taken back'],
};
const EVENT: Record<string, [Status, string]> = {
  draft: ['time', 'Draft'], proposed: ['time', 'With approvers'], approved: ['ok', 'Approved'], live: ['ok', 'On now'],
  wrap_up: ['time', 'Wrapping up'], closed: ['ok', 'Finished'], cancelled: ['bad', 'Cancelled'],
};
const OTHER: Record<string, [Status, string]> = {
  requested: ['time', 'Asked'], confirmed: ['ok', 'Booked'], waitlisted: ['time', 'On the waitlist'], scheduled: ['time', 'Coming up'],
  done: ['ok', 'Done'], ok: ['ok', 'Working'], out_of_service: ['bad', 'Broken'], open: ['time', 'Open'], happened: ['bad', 'Happened'],
  pending: ['time', 'Waiting'], held: ['time', 'Waiting for payment'], paid: ['ok', 'Paid'], refunded: ['time', 'Given back'], granted: ['ok', 'Got it'], waiting: ['time', 'Waiting'], denied: ['bad', 'Turned down'], planned: ['ok', "It's happening"], no: ['bad', 'Not this time'], skipped: ['time', 'Skipped'], todo: ['time', 'To do'], doing: ['time', 'Doing'], declined: ['bad', 'Said no'],
  accepted: ['ok', 'Said yes'], shortlisted: ['time', 'Shortlisted'], interview: ['time', 'Interview'], applied: ['time', 'New'],
  worn: ['time', 'Worn'], new: ['ok', 'New'], good: ['ok', 'Good'], damaged: ['bad', 'Damaged'], missing: ['bad', 'Missing'], repair: ['time', 'Being repaired'],
  idea: ['time', 'To ask'], proposed: ['time', 'Asked'], agreed: ['ok', 'Agreed'], not_asked: ['time', 'Not invited'], invited: ['time', 'Invited'], yes: ['ok', 'Coming'],
  awaiting_approval: ['time', 'Waiting for you'], failed: ['bad', "Didn't work"], stale: ['time', 'Out of date'], closed: ['ok', 'Closed'],
};
const PAPER: Record<string, [Status, string]> = {
  draft: ['time', 'Not sent'], submitted: ['time', 'Sent'], under_review: ['time', 'Being read'], approved: ['ok', 'Approved'], rejected: ['bad', 'Turned down'], revision: ['bad', 'Needs changes'],
};
export type Words = 'paper' | 'task' | 'shift' | 'incident' | 'event' | 'other';
export function status(kind: Words, code: string): [Status, string] {
  const table = { task: TASK, shift: SHIFT, incident: INCIDENT, event: EVENT, other: OTHER, paper: PAPER }[kind];
  return table[code] ?? OTHER[code] ?? EVENT[code] ?? ['time', cap(code.replace(/_/g, ' '))];
}

export const KINDS: Record<string, string> = {
  no_show: "Someone's missing", equipment_down: 'Something broke', speaker_delay: 'Running late', gate_overflow: 'Too crowded',
  venue_closed: "Can't use the room", other: 'Something else',
};
export const ROLES: Record<string, string> = {
  president: 'President', lead: 'Lead', member: 'Member', organiser: 'Organiser', crew: 'Crew', faculty: 'Faculty', admin: 'Campus office', student: 'Student', guest: 'Guest',
};

/** What money is for. */
export const COSTS: Record<string, string> = { venue: 'Venue', food: 'Food', stage: 'Stage and sound', prizes: 'Prizes', travel: 'Travel', printing: 'Printing', guests: 'Guests', kit: 'Equipment', sponsors: 'Sponsors', tickets: 'Tickets', grant: 'Grant', other: 'Something else' };
export const CERTS: Record<string, string> = { volunteer: 'Volunteer', committee: 'Organising committee', taking_part: 'Took part', winner: 'Winner' };
/** What kind of kit it is. Cleo swaps like for like when something breaks. */
export const KIT: [string, string][] = [['projector', 'Projector'], ['sound_system', 'Sound system'], ['microphone', 'Microphone'], ['camera_kit', 'Camera kit'], ['laptop', 'Laptop'], ['lights', 'Lights'], ['furniture', 'Furniture'], ['other', 'Something else']];
export const GUESTS: Record<string, string> = { chief_guest: 'Chief guest', speaker: 'Speaker', performer: 'Performer', judge: 'Judge', host: 'Host' };
