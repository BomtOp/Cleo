# Cleo

**Every club. Every event. Everything in sync.**

Cleo runs a college club's events, and helps the organisers recover when something goes wrong on the day. A volunteer doesn't turn up: Cleo shows which jobs that holds up, suggests who can step in and why, and puts the event back on track once an organiser approves and the person says yes.

One backend serves a website and a phone app. Both share the same screens and the same account.

**Live:** https://cleo-2t77.onrender.com (it sleeps when nobody is using it, so the first visit can take a minute)

Built for Dev Duel, Elan & nVision 2027, IIT Hyderabad.

## What it does

| | |
|---|---|
| **Campus home** | Every club in one place: what they do, when they meet, who runs them, what's next, their news, and a way to ask them something. Everyone lands here when no event needs them |
| **Clubs** | Committees and roles, member tasks, recruitment with interview slots, club equipment, contacts, handover to the next committee |
| **Planning** | Describe an event in a sentence and get a draft plan, tasks that wait on other tasks, critical path, approvals, budget, risks |
| **Crew and kit** | Shifts, matching people to jobs with reasons, auto-staffing, swaps, room and equipment bookings, joint events between clubs |
| **For guests** | A poster for every event (upload one, or Cleo draws it), swipe to pick, what to carry, a timetable that ticks itself off, live cheers, a stamp card, squads for people coming alone |
| **On the day** | Live command centre, problem reports, impact, recovery options, programme changes, crew chat with one-tap "all good?" checks, delay and emergency alerts to everyone, ticket scanning at the door, practice drills |
| **Help** | Numbers to call, "someone's hurt" straight to every organiser, a complaint box that can be anonymous |
| **Afterwards** | A photo album everyone adds to, how it felt, replay of every change, reports, runbooks to reuse, patterns across events, volunteer passports |

## Try it

Pick a sample person on the sign-in screen, or use an address below with the password `cleo-demo-2027`.

| Who | Email | What to look at |
|---|---|---|
| Ananya, Tech Club president | `ananya@demo.cleo` | The live event; then Report, "Just practising", to set off a problem |
| Kavya, volunteer | `kavya@demo.cleo` | Shifts and offers to say yes to |
| Zoya, student | `zoya@demo.cleo` | Events and tickets |

All people, clubs and events in it are made up. The sample event is always set "now"; it starts over after four hours if nobody is using it, and that wipes anything visitors added.

## Run it

**With Docker** (everything at once):

```bash
docker compose up --build        # then open http://localhost:3000
```

**Without Docker.** You need Node 22, [uv](https://docs.astral.sh/uv/) and Postgres 16.

```bash
psql postgres -c "create role cleo login password 'cleo'"
createdb -O cleo cleo && createdb -O cleo cleo_test
npm ci

cd backend && uv sync && uv run alembic upgrade head && cd ..
npm run api                      # backend on :8000, fills in the sample data
npm run web                      # website on :3000, in a second terminal
npm run mobile                   # phone app, in a third; scan the code with Expo Go
```

On a phone, enter your computer's address (such as `http://192.168.1.5:3000`) under "Where is Cleo running?" on the sign-in screen. `localhost` would mean the phone itself.

`backend/.env.example` lists the settings. `cd backend && uv run python -m app.seed` puts the sample data back.

**Checks:** `cd backend && uv run pytest` and `npm run check`.

## Put it online

`render.yaml` describes one web service and one Postgres on Render's free plan: New, Blueprint, pick this repository. The website and backend run in one container, so there is one address and one thing to wake up. A free service sleeps after 15 quiet minutes and takes about a minute to wake; the free database expires after 30 days.

The "Android app" workflow builds the installable file and attaches it to the run. It uses the live address unless the repository variable `SITE_URL` names another.

## How it fits together

```
 Website (Next.js)        Phone app (Expo)
        \                    /
      shared screens, words, types
                 |
        website address /api
                 |
         Backend (FastAPI)  ── worker: expired offers, no-shows, notifications
                 |
             Postgres
```

- `backend/app/engine` is the thinking: dependency graph, matching, staffing, schedule. Plain functions with no database.
- `backend/app/services` turns the thinking into safe changes; `api` checks who may do what.
- `shared/screens` holds every screen once. `web/src/components` and `mobile/src/components` each supply the same building blocks (buttons, sheets, drag and drop), made for their platform.

[docs/how-it-works.md](docs/how-it-works.md) walks through the code, including the recovery engine and what happens when two people act at once.

## Choices worth knowing

- **People decide.** Working out options changes nothing. An organiser approves, the replacement is asked, and the problem closes only when they accept.
- **An outdated plan is never applied.** Approval re-checks everything the option relied on, and draws up new options if anything moved.
- **Double bookings are impossible in the database**, not only discouraged in the app: Postgres exclusion constraints cover rooms, equipment, volunteers and interviewers.
- **The complaint box is closed to crew**, since a complaint may be about them. An anonymous one is stored without a name, so nobody can look it up later.
- **No trust scores and no location tracking.** Matching gives its reasons in words.

## Limits

- Event drafts and recovery options come from written rules, not from a language model.
- Photos are kept in Postgres, shrunk to 1400 pixels, because the free host has no disk. The free database holds 1 GB, so a real campus would move them to file storage.
- The helpline numbers are samples that don't connect, apart from 112.
- No payments. The budget records money; it doesn't move it.
- The phone app checks for news every few seconds while open. Neither app can reach you when it's closed. The website can buzz you from a background tab if you allow it.
- Emails need an SMTP server. Without one they are recorded as skipped.
- Repeated wrong passwords are counted per server process, which is enough for one server.

## Built with

Python 3.13, FastAPI, SQLAlchemy, Alembic, Postgres 16, OR-Tools, Pillow; TypeScript, React 19, Next.js 16, Expo 58, React Native. Every library and font is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## AI tools

Claude (Anthropic), through Claude Code, was used throughout: research, design drawings, and most of the code, tests and documentation, directed by Rohit. Commits made with it say so. Cleo itself makes no AI calls while running.
