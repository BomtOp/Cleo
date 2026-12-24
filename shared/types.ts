/** Shapes the backend sends. Times are ISO strings in UTC. */
import type { Handles } from './social';
export type Role = 'lead' | 'organiser' | 'faculty' | 'crew' | 'guest';
export type Me = {
  id: number; name: string; email: string; campus_role: 'student' | 'faculty' | 'admin'; institution: string; demo_mode: boolean;
  clubs: { id: number; name: string; colour: string; role: string }[];
};
export type EventOut = {
  id: number; name: string; slug: string; summary: string; status: string; starts_at: string; ends_at: string; capacity: number;
  going: number; walk_ins: number; registration_open: boolean; club: { id: number; name: string; colour: string }; my_registration: string | null; my_role: Role; runs: string[];
  poster: string; bring: string[]; price: number; seats_left: number; ideas_open: boolean; rating: Rating;
};
export type EventDetail = EventOut & {
  lessons?: string; can_approve_recovery?: boolean;
  members?: { user_id: number; name: string; role: string; can_approve_until: string | null }[];
  clubs?: { id: number; name: string; can_edit: boolean; host: boolean }[];
  approvals?: { id: number; round: number; step: number; approver_role: string; status: string; reason: string; decided_by: string | null }[];
};
export type Task = {
  id: number; title: string; description: string; kind: 'task' | 'milestone'; status: string; criticality: string; team: string | null;
  team_id: number | null; skill: string | null; skill_id: number | null; people_needed: number; people_yes: number; people_asked: number;
  is_micro: boolean; owner_id: number | null; starts_at: string; ends_at: string; blocked_reason: string; version: number;
};
export type Plan = {
  graph_version: number; tasks: Task[]; links: { before: number; after: number; kind: 'hard' | 'soft' }[]; critical_path: number[];
  teams: { id: number; name: string }[];
};
export type Slot = { starts_at: string; ends_at: string };
export type Assignment = Slot & {
  id: number; task_id: number; user_id: number; name: string; status: string; offer_expires_at: string | null;
  checked_in_at: string | null; share_path: string | null;
};
export type Crew = {
  people: { id: number; name: string; max_hours: number; free: Slot[] }[];
  assignments: Assignment[];
  swaps: { id: number; status: string; from: string; to: string; task: string; reason: string }[];
};
export type Candidates = { can: { user_id: number; name: string; reasons: string[] }[]; cannot: { user_id: number; name: string; reason: string }[] };
export type Check = { ok: boolean; weight: number; text: string; link: string };
export type Overview = {
  event: EventOut; readiness: { score: number; open: Check[]; passed: Check[] }; now: string; can_approve_recovery: boolean;
  crew: { needed: number; confirmed: number; checked_in: number };
  incidents: { id: number; title: string; severity: string; status: string }[];
  feed: { id: number; at: string; summary: string; actor: string }[]; chaos: boolean;
};
export type RecoveryOption = {
  id: number; rank: number; title: string; status: string; reasons: string[]; tradeoffs: string[]; decided_by: string | null;
  note: string; waiting: boolean; people: { id: number; name: string }[];
};
export type Incident = {
  id: number; event_id: number; event_name: string; kind: string; title: string; description: string; severity: string; status: string;
  is_simulation: boolean; created_at: string; resolved_at: string | null; duplicate_of: number | null; reporter: string;
  owner: string | null; can_manage: boolean; can_approve: boolean;
  impacts: { task_id: number; title: string; effect: 'blocked' | 'at_risk' | 'safe'; path: number[]; reason: string }[];
  sessions: { id: number; title: string; starts_at: string }[]; plans: RecoveryOption[];
  history: { id: number; at: string; summary: string }[];
};
export type RunItem = Slot & {
  id: number; title: string; speaker: string; status: string; venue: string | null; resource_id: number | null; task_id: number | null;
  readiness?: { ready: boolean; waiting_for: string | null; urgent: boolean };
};
export type Shift = Slot & {
  id: number; status: string; offer_expires_at: string | null; checked_in_at: string | null; event: { id: number; name: string };
  task: { id: number; title: string; description: string; status: string; version: number; team: string | null; criticality: string };
  name?: string;
};
export type Resource = {
  id: number; name: string; kind: string; category: string; capacity: number | null; location: string; status: string; owner: string;
};
export type Booking = Slot & { id: number; status: string; task_id: number | null; resource: Resource };
export type Kit = {
  bookings: Booking[]; resources: Resource[];
  busy: (Slot & { id: number; resource_id: number; club: string; mine: boolean; status: string })[];
  watch: { category: string; text: string }[] };
export type Zone = {
  id: number; name: string; kind: string; x: number; y: number; w: number; h: number; resource_id: number | null; next: string | null;
  problems: string[]; crowd: { count: number | null; capacity: number; at: string | null; by: string | null } | null;
};
export type Replay = {
  tasks: { id: number; title: string }[];
  steps: { id: number; at: string; entity: string; entity_id: number; from: string | null; to: string; summary: string; actor: string; cause: string | null }[];
};
export type Ticket = { event: { id: number; name: string; starts_at: string }; status: string; code: string | null; checked_in_at: string | null; payment: { id: number; status: string; amount: number; holds_until: string } | null };
export type Notifications = {
  unread: number;
  items: { id: number; title: string; body: string; link: string; needs_ack: boolean; created_at: string; read_at: string | null; acked_at: string | null }[];
};
export type ClubRow = {
  id: number; name: string; tagline: string; colour: string; meets: string; members: number; recruiting: boolean; my_role: string | null;
  president: { id: number; name: string } | null; next_event: { id: number; name: string; status: string; starts_at: string } | null; events_run: number;
};
export type Campus = {
  todo: { title: string; detail: string; link: string; action: string; at: string | null }[]; events: EventOut[]; clubs: ClubRow[]; people: number;
  news: { id: number; title: string; body: string; created_at: string; author: string; is_public: boolean; club: { id: number; name: string } }[];
};
export type Drive = { id: number; title: string; description: string; questions: string[]; closes_at: string; is_open: boolean };
export type Club = {
  id: number; name: string; tagline: string; colour: string; my_role: string | null; drives: Drive[];
  events: { id: number; name: string; status: string; starts_at: string }[];
  members?: { id: number; user_id: number; name: string; role: string }[];
  committee?: { label: string; roles: { id: number; title: string; responsibilities: string; name: string }[] } | null;
  handles: Handles; about: string; meets: string; member_count: number; runs_it: { user_id: number; name: string; role: string }[];
  announcements: { id: number; title: string; body: string; created_at: string; author: string; is_public: boolean }[];
  tasks?: { id: number; title: string; status: 'todo' | 'doing' | 'done'; due_at: string | null; assignee: { id: number; name: string } | null }[];
};
export type Profile = {
  bio: string; interests: string[]; opted_out: string[]; shared_pool: boolean; max_hours: number;
  skills: { id: number; name: string; verified: boolean; needs_verification: boolean }[]; availability: Slot[];
};
export type Passport = {
  name: string; code: string; user_id: number; hours: number; events: number; verified_skills: string[];
  certificates: { event: string; kind: string; detail: string; hours: number; code: string; issued_at: string }[];
  posts: { title: string; event: string; responsibilities: string; starts_at: string }[];
  /** Shifts they turned up to. Left out of the shared page. */
  attendance: { came: number; all: number } | null;
  work: { title: string; criticality: string; team: string | null; event: string; starts_at: string; ends_at: string; checked_in: boolean }[];
};
/** A job someone could pick up themselves, or why they can't. */
export type TaskOpen = Task & { why_not: string | null };
/** Where someone is at a chosen moment, for the crew picture. */
export type CrewSpot = { id: number; name: string; where: 'work' | 'free'; note?: string };
/** What a poster needs. `poster` is the key of an uploaded picture, or empty for a drawn one. */
export type PosterOf = { name: string; poster: string; colour: string; starts_at: string; status: string };
export type Alert = {
  id: number; kind: 'delay' | 'emergency' | 'news'; audience?: string; title: string; body: string; created_at: string;
  total_recipients?: number; acked_count?: number; my_receipt?: boolean; my_acked?: boolean; unacked?: { id: number; name: string }[];
};
export type PublicEvent = PosterOf & {
  id: number; summary: string; ends_at: string; club: string; seats_left: number; going: number; registration_open: boolean; bring: string[]; alerts: Alert[];
  schedule: { id: number; title: string; speaker: string; starts_at: string; ends_at: string; status: string; venue: string | null }[];
  price: number; ideas_open: boolean; rating: Rating; club_rating: Rating; speakers: Speaker[]; reviews: Review[];
};
export type Snap = {
  id: number; key: string; caption: string; width: number; height: number; by: string; user_id: number; mine: boolean; created_at: string;
  loves: number; loved: boolean; reported: boolean; hidden?: boolean; reports?: number;
  added_by: string; album_id: number | null; category: string; state: 'waiting' | 'approved' | 'rejected'; featured: boolean; agreed: boolean;
  /** What kind of video it is. Empty for a photo. */
  clip: string;
};
/** The least a picture needs to be shown. */
export type Pic = Pick<Snap, 'id' | 'key' | 'caption' | 'by' | 'width' | 'height' | 'clip'> & Partial<Pick<Snap, 'hidden' | 'loves' | 'loved' | 'state' | 'featured'>>;
export type Album = { can_add: boolean; can_manage: boolean; checked: boolean; categories: Record<string, string>; photos: Snap[];
  albums: { id: number; name: string; category: string; note: string; is_public: boolean; code: string }[] };
export type Message = {
  id: number; text: string; is_check: boolean; created_at: string; mine: boolean; user: { id: number; name: string; organiser: boolean };
  answers: { id: number; name: string; ok: boolean }[];
};
export type Line = { id: number; label: string; phone: string; campus: boolean };
export type Complaint = { id: number; about: string; text: string; status: 'new' | 'looking' | 'sorted'; reply: string; created_at: string; by: string | null };
export type HelpDesk = { lines: Line[]; can_manage: boolean; mine: Complaint[]; inbox: Complaint[] | null };
export type Stamp = { key: string; title: string; how: string; got: boolean };
export type Fun = {
  stamps: Stamp[]; cheers: Record<string, { total: number; mine: number }>; vibe: { vibe: string; note: string } | null; vibes: Record<string, number>; notes: string[];
};
export type Squad = { id: number; name: string; meet: string; size: number; count: number; mine: boolean; people: { id: number; name: string; handles?: Handles }[] };

export type Rating = { count: number; average: number | null };
export type Review = { id: number; stars: number; text: string; reply: string; created_at: string; by: string; mine?: boolean; reported?: boolean; hidden?: boolean; reports?: number };
export type Reviews = Rating & {
  spread: number[]; club: Rating & { name: string }; mine: Review | null; why_not: string | null; can_reply: boolean; can_judge: boolean; reviews: Review[];
};
export type Speaker = {
  id: number; kind: 'chief_guest' | 'speaker' | 'performer' | 'judge' | 'host'; name: string; designation: string; organisation: string; bio: string; part: string;
  links: string[]; photo: string; checked: boolean; sessions: { id: number; title: string; starts_at: string; status: string }[];
};
export type ShareLink = { path: string; code: string; visits: number; joined: number; club_handles: Handles; my_handles: Handles };
export type News = {
  id: number; title: string; body: string; created_at: string; club: { id: number; name: string; colour: string; handles: Handles };
  event: (PosterOf & { id: number; slug: string }) | null;
};
export type CleoSays = { answer: string | null; source: string | null; sure: boolean; by: 'cleo' | 'claude' };
export type Question = { id: number; text: string; answer: string; people: number; mine: boolean; created_at: string };
export type Questions = { can_manage: boolean; claude: boolean; answered: Question[]; waiting: Question[] };
export type Permission = {
  id: number | null; from: 'team' | 'cleo'; status: 'granted' | 'waiting' | 'denied'; title: string; detail: string; holder: string; decider: string; outside: boolean;
  reason: string; at: string; needed_by: string | null; asked_by: string | null; written_by: string | null; link: string | null; can_decide: boolean; can_edit: boolean;
};
export type Asked = { id: number; title: string; detail: string; holder: string; needed_by: string | null; asked_by: string | null; event: { id: number; name: string; starts_at: string } };
export type Idea = {
  id: number; text: string; status: 'open' | 'planned' | 'no'; reply: string; up: number; down: number; mine: boolean; my_vote: boolean | null; hidden?: boolean; reports?: number; by?: string;
};
export type Ideas = { open: boolean; prompt: string; can_manage: boolean; deck: { id: number; text: string }[]; swiped: number; people: number; ranked: Idea[]; left: number };
export type Payment = {
  id: number; code: string; label: string; amount: number; status: 'pending' | 'paid' | 'expired' | 'refunded'; method: string; problem: string; holds_until: string; created_at: string;
  paid_at: string | null; refunded_at: string | null; handed_over_at: string | null; is_ticket: boolean; event: { id: number; name: string; starts_at: string }; practice: boolean; by?: string; name?: string;
};
export type Extra = { id: number; name: string; price: number; left: number; on_sale: boolean; stock?: number };
export type LiveQuestion = {
  id: number; speaker_id: number | null; speaker_name: string | null; text: string; status: 'open' | 'live' | 'answered';
  by: string; mine: boolean; votes: number; my_vote: boolean; created_at: string;
};
export type LivePoll = {
  id: number; question: string; options: string[]; counts: number[]; total_votes: number; my_vote: number | null; closed: boolean; created_at: string;
};
export type QaBoard = { can_manage: boolean; speakers: { id: number; name: string }[]; questions: LiveQuestion[]; polls: LivePoll[] };
export type ShiftNote = { id: number; text: string; urgent: boolean; by: string; resolved: boolean; created_at: string };
export type RadioChannel = { id: string; label: string };
export type RadioPeer = { id: number; name: string; in_call: boolean; muted: boolean; me: boolean };
export type RadioTx = {
  id: number; kind: 'voice' | 'code' | 'text'; text: string; priority: boolean; duration_ms: number;
  has_audio: boolean; by: string; user_id: number; mine: boolean; created_at: string;
};
export type RadioState = {
  channel: string; channels: RadioChannel[]; can_priority: boolean; me: { id: number; name: string };
  online: RadioPeer[]; in_call_count: number; transmissions: RadioTx[];
};
