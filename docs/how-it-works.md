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
| Two people paying for the last T-shirt | The event is locked while stock is counted. An unpaid order holds one for ten minutes, then the worker lets it go |
| Paying twice for one ticket | `uq_payments_one_per_ticket`: one live payment per ticket |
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

Videos are checked by their first bytes, not their name, and streamed in pieces so a phone can skip ahead. With checking switched on, a photo waits until the media team says yes. A public album only shows photos that are approved, not hidden, and marked as agreed by the people in them. Making an album private throws its code away, so an old QR code stops working.

## Looking after one part of an event

`may_run` and `need_area` in `core/permissions.py`. Organisers run everything. A department with `looks_after = "guests"` lets its own head run the guests, and nothing else. The menus use the same answer (`runs` on the event), so nobody sees a page they can't open.

## Letters, reports and certificates

`services/pdf.py` draws every PDF with ReportLab. The figures in a final report are counted when it opens (`services/report.py`), and copied into `report_versions` when it's sent, so a sent report never changes. A certificate is given only to people the records say earned one. Cancelling keeps the row, so its code says it no longer counts.

## Bills

`api/spending.py`. Approving locks the budget line and adds the bill to it in one transaction, so two approvals can't lose one. Nobody can approve or pay back their own bill.

## Equipment and supplies

`services/kit.py`, `api/stock.py`. Everything that happens to a thing adds a row to its log. Taking supplies locks the row, so a count can't go below zero. The worker reminds whoever is late, once a day.

## From idea to handover

`services/lifecycle.py` works out how far each step has got by counting records. Nothing stores "step 7 done", so it can't be wrong. Starting a club handover gathers unpaid bills, sponsor promises, letters and reports along with the open tasks.

## Chat, alerts and complaints

Crew chat asks for new messages every three seconds. A "check" is a message with buttons, and "Need a hand" tells the organisers. `services/alerts.py` sends one alert to everyone with a ticket or a shift. A new delay replaces the old one, so guests never see two. Moving a session on the programme sends the delay by itself. "Someone's hurt" opens a normal problem report, so it shows up in the live view and the replay.

An alert can also go to one group: guests who have checked in, the crew, the organisers, or one team. `showing()` decides who can read it: the public page only ever gets messages for everyone, and a message for a group is shown to the people it was sent to and to the organisers. Each person asked to confirm has a receipt. "Got it" on the event page and "Got it" in the inbox both call `confirm()`, which settles the receipt and any reminders, so the count is the same either way.

## Notifications when the site is closed

Every message is saved with `push_status = 'queued'` in the same transaction as the change it is about. The worker sends it afterwards (`services/push.py`), so a rolled-back change never buzzes anyone and a slow push service holds nothing up. Each one gets a single try, because the message is in the inbox anyway. The browser gives Cleo the address to post to, so only the push services of Google, Mozilla, Apple and Microsoft are accepted; otherwise anyone could point the server at an address of their choosing. The signing keys are made on first use and kept in the database.

## Live Q&A

`api/comms.py`. One vote per person is the table's primary key. A person can ask six questions in ten minutes. People can remove their own, and organisers can remove any. Questions close when the event does.

## Sharing

`api/reach.py`. The first time someone shares, they get a short code, and their link ends in `?by=` that code. A visit counts once an hour per visitor, and a sign-up remembers which link it came from. When a link is pasted into a chat, the website's `/e/[slug]` page gives the title and a picture that `services/card.py` draws with the poster on it.

## Reviews and suggestions

Only someone who had a ticket can review, and only after the event. If the door scanned tickets, theirs must be one of them. People who ran the event can't rate it. Organisers can reply but can't hide a review; three reports hide it until the campus office has read it. In the suggestion box, guests see the ranking only after swiping, so the first favourites don't sway everyone else. Organisers mark an idea as happening, or not with a reason.

## Ask Cleo

`services/answers.py`. It gathers what the event has saved: answers organisers gave before, the programme, packing list, prices and speakers. Word matching picks the fact that fits. If none does, it says it doesn't know and offers to send the question to the organisers, whose answer is then there for everyone. With an API key set, Claude writes the answer from those same facts, and word matching stays as the fallback.

## Permissions board

`api/permits.py` puts campus approvals, borrowed rooms and kit, and any other request on one page, in three groups. The person asked gets it in their inbox and says yes, or no with a reason. Asking again after a no keeps the first answer on record.

## Payments

`api/payments.py` and `services/tickets.py`. Asking for a paid seat creates a payment and holds the seat for ten minutes. Paying confirms the ticket in the same transaction. If the time runs out, the worker frees the seat for the waitlist. A refund keeps its receipt. The step that would call a payment provider is the only practice part, and the page says so.

## Offline on the phone

`mobile/src/lib/store.ts` keeps the last thing each screen loaded. Checking in, starting and finishing a job are queued with their own id. When the signal returns, `/sync` applies them in order. The id makes a repeat harmless, and a change that no longer fits goes to a person to sort out.

## Finding your way around

`shared/links.ts` decides where every page lives, for both apps. Five places never change: Home, Events, Clubs, Inbox and Me. Inside an event the sections follow the order the work happens: Overview, Plan, Crew, Live, Guests, After. Guests get Event, Questions, Join in and Help. `wayfind()` takes the address and says which section is lit, the page's name and the way back, so no screen has to know. `npm test` checks that every link has a page in both apps, that no page sits in two places, and that no section has more than six.

## One set of screens, two apps

A file in `shared/screens` imports `@/components/ui` and `@/lib/data`. In the website `@/` means `web/src`, in the phone app `mobile/src`. Both folders offer the same names, so the screen doesn't know which one it runs in. Dragging, maps and the camera are written separately for each.

## Questions a judge might ask

- **Why not Firebase?** The hard parts are locks, constraints and undoing half-finished changes. Those need a real database transaction.
- **Why is OR-Tools here?** Filling many jobs at once. Going one by one can use up the only sound engineer on a job anyone could do. `engine/staffing.py` solves them together.
- **Is it AI?** Only Ask Cleo can use a language model, and only with a key. Cleo's plans and recovery suggestions follow written rules, so the same situation gives the same answer and it can say why.
- **Are the payments real?** No. A real one needs a merchant account and a signed callback from the provider, which would confirm the payment where the Pay button does now.
- **What if the server stops halfway through a recovery?** The transaction rolls back and the event is as it was.
- **What would break first at a larger size?** The worker runs inside the one server process, and each open website page holds a stream. Both would move to their own service.
