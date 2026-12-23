# How Cleo works

A walk through the code for anyone who has to explain or change it. Read it with the files open.

## Follow one problem through the code

Kavya is due at the AV desk and doesn't turn up.

1. **Noticing.** `worker.spot_no_shows` finds people on important jobs who haven't checked in ten minutes after the start, or someone reports it. Both reach `services/recovery.report`. An organiser's word counts straight away; anyone else's waits to be confirmed, so a false alarm can't disrupt the event.
2. **Effect.** `recovery.confirm` marks the assignment as a no-show and updates the task to show it is short of people.
3. **Impact.** `engine/graph.blast_radius` walks the tasks in dependency order. For each task it looks at what it waits on:
   - already done: safe, and it shields everything behind it;
   - waits on something with no known finish: blocked;
   - waits on something late: at risk, unless the gap between the two absorbs the delay;
   - a "would rather" link: at risk, and it spreads no further.
4. **Options.** `recovery.analyse` builds the possible plans, and an organiser sees them side by side. For people, `engine/matching` first rules out anyone who can't do it (busy, missing the skill, too many hours), then ranks the rest by how much else they have on, team, experience, interests and whether they get a break. Each point comes with a sentence.
5. **Approval.** `recovery.approve` locks the event, then `stale_reasons` checks that everything the plan relied on still holds. If something moved, the plan is marked stale and new ones are made. If not, all its actions happen inside one savepoint: all or none.
6. **Asking.** The replacement gets an offer with ten minutes to answer. Yes closes the incident. No, or silence, produces new options without them.

## What stops two people clashing

| Situation | What handles it |
|---|---|
| Two clubs book one hall | `ex_bookings_no_overlap`, a Postgres exclusion constraint. The friendly check runs first; the constraint has the last word |
| Two organisers ask the same person | `ex_assignments_no_overlap`, the same idea for people |
| The last seat | The event row is locked while seats are counted; the next person joins the waitlist |
| Two links that together make a loop | The event is locked, then `cycle_if_added` looks for a path back |
| A double tap or a retry | The `Idempotency-Key` header: the second request gets the first one's answer |
| Two people edit one task | A version number. The later save is told what happened |
| An old recovery plan | `stale_reasons` |

Each has a test in `backend/tests`, and several run two requests at the same time against a real Postgres.

## History

`core/history.move` is the only way a status changes. It checks the step is allowed and writes a row to `state_transitions` in the same transaction. Replay reads those rows in order. A database trigger refuses edits to them.

## Permissions

`core/permissions.py`. Roles belong to a club or an event, so being president of one club gives nothing in another. An event you may not see answers "not found", which avoids confirming that it exists.

## Signing in

`core/security.py`. Passwords are hashed. A session is a random token, and only its hash is stored. The website keeps the token in a cookie that scripts can't read; the phone app keeps it in the phone's secure storage and sends it as a header.

## Staying up to date

The website holds one stream open (`/events/{id}/stream`). The phone asks `/events/{id}/pulse` every four seconds. Either one says "something changed", and the open screens fetch again.

## Posters and photos

`services/pictures.py`. The app shrinks a picture before sending it. The server opens it with Pillow, refuses anything that isn't a picture or is too large, turns it the right way up, and saves two JPEG sizes. Saving again drops the hidden details, such as where the photo was taken. Three reports hide a photo until an organiser looks.

## Chat, alerts and complaints

Crew chat asks for new messages every three seconds. A "check" is a message with buttons, and "Need a hand" tells the organisers. `services/alerts.py` sends one alert to everyone with a ticket or a shift. A new delay replaces the old one, so guests never see two. Moving a session on the programme sends the delay by itself. "Someone's hurt" opens a normal problem report, so it shows up in the live view and the replay.

## Offline on the phone

`mobile/src/lib/store.ts` keeps the last thing each screen loaded. Checking in, starting and finishing a job are queued with their own id. When the signal returns, `/sync` applies them in order. The id makes a repeat harmless, and a change that no longer fits goes to a person to sort out.

## One set of screens, two apps

A file in `shared/screens` imports `@/components/ui` and `@/lib/data`. In the website `@/` means `web/src`, in the phone app `mobile/src`. Both folders offer the same names, so the screen doesn't know which one it runs in. Dragging, maps and the camera are written separately for each.

## Questions a judge might ask

- **Why not Firebase?** The hard parts are locks, constraints and undoing half-finished changes. Those need a real database transaction.
- **Why is OR-Tools here?** Filling many jobs at once. Going one by one can use up the only sound engineer on a job anyone could do. `engine/staffing.py` solves them together.
- **Is it AI?** Cleo's suggestions follow written rules, so the same situation gives the same answer and it can say why.
- **What if the server stops halfway through a recovery?** The transaction rolls back and the event is as it was.
- **What would break first at a larger size?** The worker runs inside the one server process, and each open website page holds a stream. Both would move to their own service.
