# Cleo

**Every club. Every event. Everything in sync.**

Cleo runs a college club's events, and helps the organisers recover when something goes wrong on the day. A volunteer doesn't turn up: Cleo shows which jobs that holds up, suggests who can step in and why, and puts the event back on track once an organiser approves and the person says yes.

One backend serves a website and a phone app. Both share the same screens and the same account.

**Live:** https://cleo-2t77.onrender.com (it sleeps when nobody is using it, so the first visit can take a minute or so)

**Android app:** [cleo.apk](https://github.com/BomtOp/Cleo/releases/download/android/cleo.apk), for phones with a 64-bit ARM chip, which is nearly all recent ones

Built for Dev Duel, Elan & nVision 2027, IIT Hyderabad.

## Why not a WhatsApp group?

**Who it's for:** the student organisers who run a club event, the volunteers on shift, the faculty and offices who approve it, and the students who come.

**How it's done today:** a WhatsApp group for the crew, a Google Form for sign-ups, a spreadsheet for shifts and money, and phone calls when something breaks.

| What they need | Why the usual tools fail | What Cleo does |
|---|---|---|
| Know who is on which job, right now | The sheet says who *should* be there. Nobody updates it on the day | People check in to their job, and a gap on an important job is noticed ten minutes after the start |
| Know what a problem breaks | A chat holds messages, not jobs. It can't tell you the keynote now waits on a sound check | Jobs know what they wait on, so Cleo lists everything that is held up |
| Find a stand-in fast | "Is anyone free?" gets twenty replies or none, and two people may both go | It rules out anyone busy or without the skill, ranks the rest with reasons, and asks one person at a time |
| Be sure a message arrived | Blue ticks in a big group say little, and the message scrolls away | Each person taps "Got it", and silence is passed on to an organiser |
| Not book the same thing twice | Two people edit the sheet, or a Form takes a sign-up after the last seat | The database refuses overlapping bookings, and seats are counted under a lock |
| Teach next year's committee | The group goes quiet and the sheet's owner graduates | The history, the final report and a handover list stay with the club |

**Why switch:** on the day, the crew only has to answer "I'll do it" or "I'm here". Nobody has to give up WhatsApp either: posters and announcements can be shared there with a link.

**When only some people use it:** organisers can report a problem for someone who never opens the app, invited guests answer from a link without an account, and the door can count people in without a ticket.

## What it does

| | |
|---|---|
| **Campus home** | Every club in one place: what they do, when they meet, who runs them, what's next, their news, and a way to ask them something. Everyone lands here when no event needs them |
| **Clubs** | Committees and roles, member tasks, recruitment with interview slots, club equipment, contacts, handover to the next committee |
| **Planning** | Describe an event in a sentence and get a draft plan, tasks that wait on other tasks, critical path, approvals, budget, risks |
| **Letters** | Permission letters and NOCs drafted from the event's own details, edited and sent in Cleo, answered with a reason, printed with a code that proves they're real. Every version is kept |
| **Committee** | An org chart for each event, a dashboard for the event's head and one for each department. A department can be put in charge of photos, guests, sponsors or money |
| **Calendar** | Month, week and list views of everything an event needs, with clashes shown for people, rooms and kit |
| **Crew and kit** | Shifts, matching people to jobs with reasons, auto-staffing, swaps, room and equipment bookings, joint events between clubs |
| **Equipment** | A sticker with a QR code on each thing, who has it, repairs and checks, reminders when it's late, and a count of things that run out |
| **Money** | Budget by department, bills with receipts, approval by someone other than the sender, a record of who was paid back, spreadsheet and PDF |
| **Sponsors** | Packages, proposals, promises with proof, and a report to send them afterwards |
| **Guest care** | Invitations a guest answers without an account, travel, stay, food, who meets them, and a day sheet |
| **For guests** | A poster for every event (upload one, or Cleo draws it), swipe to pick, what to carry, a timetable that ticks itself off, live cheers, a stamp card, squads for people coming alone |
| **Getting the word out** | Add an event to your calendar. Share a poster or an announcement to WhatsApp, X, LinkedIn, Telegram or a phone's share sheet. Everyone's link is their own, so organisers see who brought people in. Clubs and people can add their social handles |
| **Hearing back** | A suggestion box you swipe through, with the favourites ranked for organisers; star ratings and reviews from people who came; Ask Cleo, which answers questions about the event and passes on the ones it can't |
| **Live Q&A** | Guests ask questions and vote them up, organisers put one on stage, and quick polls show the split |
| **Speakers** | Chief guests and speakers with a photo, what they do, their part in the event, and links an organiser has checked |
| **Permissions** | One board of who has said yes, who hasn't answered and who said no, with the reason |
| **Paying** | Tickets and extras such as T-shirts and food, by UPI, card, net banking or wallet, with receipts, history, refunds and a list for the organisers. **Practice money only** |
| **On the day** | Live command centre, problem reports, impact, recovery options, programme changes, crew chat with one-tap "all good?" checks, delay and emergency alerts to everyone, private messages to one team, the crew or the organisers with a count of who has said "Got it", handover notes between shifts, ticket scanning at the door, practice drills |
| **Help** | Numbers to call, "someone's hurt" straight to every organiser, a complaint box that can be anonymous |
| **Photos** | Everyone adds photos and short videos, the media team approves them, public albums open from a QR code and only hold pictures whose people agreed, and a memory wall tells the day in order |
| **Afterwards** | A final report filled in from the records, this year against last year, what went wrong and why, certificates anyone can check by code, how it felt, replay of every change, reports, runbooks to reuse, patterns across events, volunteer passports |

## Try it

Pick a sample person on the sign-in screen, or use an address below with the password `cleo-demo-2027`.

| Who | Email | What to look at |
|---|---|---|
| Ananya, Tech Club president | `ananya@demo.cleo` | The live event; then Report, "Just practising", to set off a problem |
| Kavya, volunteer | `kavya@demo.cleo` | Shifts and offers to say yes to |
| Zoya, student | `zoya@demo.cleo` | Open Mic Night: buy a seat, ask Cleo something. The fest: swipe on ideas |
| Prof. Menon, faculty | `prof.menon@demo.cleo` | Approvals and permission requests |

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

`backend/.env.example` lists the settings. `ANTHROPIC_API_KEY` is optional and costs money per question; on Render, add it under the service's Environment. `cd backend && uv run python -m app.seed` puts the sample data back.

**Checks:** `cd backend && uv run pytest` and `npm run check`.

## Put it online

`render.yaml` describes one web service and one Postgres on Render's free plan: New, Blueprint, pick this repository. The website and backend run in one container, so there is one address and one thing to wake up. A free service sleeps after 15 quiet minutes and takes about a minute to wake; the free database expires after 30 days.

The "Android app" workflow builds the installable file and puts it on the [Releases page](https://github.com/BomtOp/Cleo/releases/tag/android). It uses the live address unless the repository variable `SITE_URL` names another.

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
- Ask Cleo matches words in the event's own details unless an Anthropic API key is set, so it misses unusual wording. It then offers to pass the question to an organiser.
- Photos and videos are kept in Postgres, photos shrunk to 1400 pixels and videos up to 8 MB, because the free host has no disk. The free database holds 1 GB, so a real campus would move them to file storage.
- The helpline numbers are samples that don't connect, apart from 112.
- Bills, sponsor money and refunds to volunteers are records. Cleo never moves money, so someone pays outside it and writes that down.
- Clash warnings cover what is in Cleo. It can't see a lecture timetable or another calendar.
- The phone app opens videos in the browser.
- Radio needs a microphone, so recording and calls work on the website only. Calls go straight between browsers with no relay server, so some strict networks will block them. Each event keeps the sound of its latest 100 clips.
- **Payments are practice.** No money moves, and Cleo never asks for a card number or a PIN. Taking real money needs a merchant account with a payment provider. The seat hold, receipt and refund around it are real code.
- Cleo never posts for anyone. It opens the app with the words and link filled in. Instagram has no link for that, so it goes through the phone's share sheet or a saved picture.
- The website can send you a notification when it's closed, if you allow it (on an iPhone, only after you add it to the home screen). The phone app can't: it checks for news every few seconds while open.
- Emails need an SMTP server. Without one they are recorded as skipped.
- Repeated wrong passwords are counted per server process, which is enough for one server.

## Built with

Python 3.13, FastAPI, SQLAlchemy, Alembic, Postgres 16, OR-Tools, Pillow, ReportLab, pywebpush, the Anthropic SDK (optional at run time); TypeScript, React 19, Next.js 16, Expo 58, React Native. Every library and font is credited in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## AI tools

Two AI tools were used, directed by Rohit:

- **Claude (Anthropic), through Claude Code**, throughout: research, design drawings, and most of the code, tests and documentation. Commits made with it say so.
- **Google Antigravity**, for the first version of messages to chosen groups with receipts, browser push, live Q&A and polls, shift handover notes, calendar/WhatsApp exports (`113bc2f`), Team Radio walkie-talkie & WebRTC calls (`a082610`), and the Guided Judge Tour, Mission Control, Quick Jump Search, Door Chime/Walk-in, Session Bookmarks, and Event Recap (`2f90413`). Claude then reviewed those commits, fixed their bugs and added tests.
- **The demo video**: Claude wrote the script, and the animation, music and sound effects as code. The narration is an AI voice, [Kokoro](https://github.com/thewh1teagle/kokoro-onnx). The app screens in it are real recordings of Cleo with sample data.

While running, Cleo makes one kind of AI call, and only if `ANTHROPIC_API_KEY` is set: Ask Cleo sends the question and the event's guest-facing details to Claude Opus 5.6 for an answer. Who asked is not sent. Without a key, or if the call fails, the built-in word matching answers instead.
