# Cleo — Solo Technical Q&A Prep Sheet (Dev Duel Final, IIT Hyderabad)

Use this 1-page cheat sheet to walk judges through Cleo's architecture, concurrency guarantees, and edge-case handling during live Q&A.

---

## 1. Architecture in 30 Seconds
- **Backend**: FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL 16 (`backend/app/`). No BaaS (no Firebase/Supabase).
- **Engine vs. Services vs. API**:
  - `backend/app/engine/`: Pure Python functions (dependency graph, critical path, volunteer matching, scheduling) — zero DB coupling, easy to unit-test.
  - `backend/app/services/`: Transactional state changes (`recovery.py`, `alerts.py`, `tickets.py`, `push.py`).
  - `backend/app/api/`: Role-based access control (`get_event`, `event_role`), input validation (Pydantic), and HTTP routes.
- **Shared Frontend**: `shared/screens/` and `shared/parts/` are written once and consumed by both **Next.js 16** (`web/`) and **Expo / React Native** (`mobile/`).

---

## 2. Concurrency & Edge Cases (Judges' Favorite Questions)

### Q: How do you prevent double-booking rooms, equipment, or volunteers?
- **Answer**: Enforced at the **PostgreSQL database level** using `btree_gist` exclusion constraints (`EXCLUDE USING gist`), not just application-level `if` checks. Even under simultaneous requests, Postgres rejects overlapping bookings atomically.
- **Where**: `ex_assignments_no_overlap` and `ex_bookings_no_overlap` in `backend/app/models/events.py`, and verified in `backend/tests/test_races.py`.

### Q: What happens if two organisers click "Approve" on a recovery plan at the same time, or a network retry sends the same request twice?
- **Answer**:
  1. **Idempotency keys** (`backend/app/core/idempotency.py`, `once()`): Retries with the same `Idempotency-Key` return the cached response without duplicating side effects.
  2. **Stale plan detection** (`backend/app/services/recovery.py`): Before applying a recovery option, Cleo re-checks the live state of every dependency; if anything changed since the plan was computed, it refuses to apply and generates fresh options.
  3. **Background worker safety** (`backend/app/worker.py`): The jobs that send or release things (`expire_offers`, `free_unpaid_seats`, `escalate`, `deliver`) use `SELECT ... FOR UPDATE SKIP LOCKED`, so two workers never take the same row. `spot_no_shows` doesn't lock. If someone has just reported the same problem, the second report is refused and skipped.

### Q: How does the No-Show Recovery flow work end-to-end?
- **Answer**:
  1. If a volunteer on a high/critical task doesn't check in within 10 minutes of start, `spot_no_shows()` in `backend/app/worker.py` (or an organiser via Report) opens an `Incident`.
  2. `backend/app/services/recovery.py` traces downstream dependent tasks and ranks available, non-conflicting replacement volunteers with plain-English reasons.
  3. **Human-in-the-loop**: Nothing changes until an organiser approves an option AND the replacement accepts.

### Q: How does Team Radio (Walkie-Talkie + Live Voice Calls) work without paid third-party services?
- **Answer**:
  - **Push-to-Talk voice clips** (`backend/app/api/radio.py`): Recorded via browser `MediaRecorder` (32 kbit/s, 30 seconds at most, capped at 750 KB), stored in Postgres `radio_transmissions`, and streamed on demand via `/events/{id}/radio/audio/{tx_id}`.
  - **Instant Channel Voice Calls**: Peer-to-peer **WebRTC** (`RTCPeerConnection` + Google public STUN) using Cleo's own Postgres-backed signaling endpoints (`/radio/presence`, `/radio/signal`, `/radio/signals`). The higher `user_id` makes the offer, so two people never offer at once. There is no TURN relay, so some strict networks will block a call. Say so if asked.
  - **Access control**: Crew-only (`lead`, `organiser`, `faculty`, `crew`); guests get `403`, and the `Organisers` channel is restricted to `MANAGE` roles.

### Q: What stops someone uploading a web page as a "voice clip"?
- **Answer**: Only sound types are accepted, and clips are served with `nosniff` and a sandboxing content policy, so a browser never runs one. See `test_a_clip_can_only_be_sound` in `backend/tests/test_radio.py`.

### Q: How do walk-ins work, if a ticket needs an account?
- **Answer**: They are a count on the event (`events.walk_ins`), not a ticket in someone else's name. Adding one locks the event row, so two doors can't both use the last seat, and walk-ins count in the final report.

### Q: How do Targeted Broadcasts & Read Receipts replace WhatsApp groups?
- **Answer**:
  - `backend/app/services/alerts.py` slices recipients by `audience` (`everyone`, `checked_in`, `crew`, `organisers`, or `team:<name>`) and inserts one `AlertReceipt` row per recipient inside the same transaction.
  - Recipients tap **Got it** (`POST /events/{id}/alerts/{alert_id}/ack`), updating `acked_at`. Organisers see live `X/Y confirmed` counts and can one-tap **Ping** (`POST .../ping`, throttled) only the unacknowledged recipients.

### Q: How do Web Push notifications work when the browser tab is closed?
- **Answer**:
  - `web/public/sw.js` registers a Service Worker listening for `push` and `notificationclick`.
  - Cleo makes its own VAPID key pair once and keeps it in Postgres, so there is nothing to set up. `backend/app/services/push.py` sends encrypted Web Push payloads via `pywebpush` and automatically deletes expired (`404`/`410`) subscriptions.

---

## 3. Quick Demo Accounts (Password: `cleo-demo-2027`)
- **Ananya** (`ananya@demo.cleo`) — Club President / Organiser (Mission Control, Team Radio, Broadcasts, Recovery)
- **Kavya** (`kavya@demo.cleo`) — Volunteer (Shifts, Handover Notes, Team Radio)
- **Zoya** (`zoya@demo.cleo`) — Student (Campus Home, Live Q&A & Polls, Practice Tickets, Swipe Ideas, Recap)
- **Prof. Menon** (`prof.menon@demo.cleo`) — Faculty (Approvals & Permission Letters)
