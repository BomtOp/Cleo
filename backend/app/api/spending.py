"""Bills: anyone on the team can send one in, someone else has to say yes, and the budget follows."""
import csv
from io import StringIO

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from ..core.db import now
from ..core.errors import conflict, forbidden, invalid, not_found
from ..core.history import audit
from ..core.idempotency import Key, once
from ..core.permissions import INSIDE, event_role, get_event, may_run, need_area
from ..core.security import DB, Me
from ..models import BudgetLine, Club, Document, Event, EventPost, EventTeam, Expense, Institution, Payment, User
from ..services import pdf, report
from ..services.crew import organisers
from ..services.files import files_of, keep
from ..services.notify import tell
from .clubs import get_or_404, names
from .files import OWNERS, download

router = APIRouter(tags=["money"])
SAID = {"waiting": "Waiting", "approved": "Approved", "rejected": "Turned down", "paid": "Paid back"}


def _heads(db, user: User, e: Event) -> set[int]:
    """Departments this person runs."""
    return set(db.scalars(select(EventTeam.id).outerjoin(EventPost, (EventPost.team_id == EventTeam.id) & (EventPost.user_id == user.id) & EventPost.level.in_(("dept_head", "joint_head"))).where(
        EventTeam.event_id == e.id, or_(EventTeam.lead_id == user.id, EventPost.id.is_not(None)))))


@router.get("/events/{event_id}/expenses")
def expenses(event_id: int, user: Me, db: DB):
    """Whoever runs the money sees every bill. A department's head sees their department's, everyone else their own."""
    e = get_event(db, user, event_id, *INSIDE)
    manage = may_run(db, user, e, "money")
    whole = manage or event_role(db, user, e) == "faculty"
    heads = _heads(db, user, e)
    q = select(Expense).where(Expense.event_id == e.id)
    if not whole:
        q = q.where(or_(Expense.by_id == user.id, Expense.team_id.in_(heads)))
    rows = db.scalars(q.order_by(Expense.id.desc())).all()
    who, files = names(db, [x.by_id for x in rows] + [x.decided_by for x in rows]), files_of(db, "expense", [x.id for x in rows])
    teams = db.scalars(select(EventTeam).where(EventTeam.event_id == e.id).order_by(EventTeam.name)).all()
    lines = db.scalars(select(BudgetLine).where(BudgetLine.event_id == e.id, BudgetLine.kind == "expense").order_by(BudgetLine.id)).all() if whole or heads else []
    total = lambda *s: sum(x.amount for x in rows if x.status in s)
    return {
        "can_manage": manage, "whole": whole, "teams": [{"id": t.id, "name": t.name} for t in teams],
        "lines": [{"id": x.id, "label": x.label, "planned": x.planned, "actual": x.actual, "team_id": x.team_id} for x in lines if whole or x.team_id in heads],
        "shares": [s for s in report.spent_by_team(db, e) if whole or s["id"] in heads],
        "totals": {"waiting": total("waiting"), "approved": total("approved", "paid"), "to_pay": sum(x.amount for x in rows if x.status == "approved" and x.pay_back)},
        "bills": [{"id": x.id, "what": x.what, "amount": x.amount, "pay_back": x.pay_back, "status": x.status, "reason": x.reason, "by": who[x.by_id], "mine": x.by_id == user.id, "team_id": x.team_id, "line_id": x.line_id,
                   "decided_by": who.get(x.decided_by), "decided_at": x.decided_at, "paid_at": x.paid_at, "paid_note": x.paid_note, "created_at": x.created_at, "files": files.get(x.id, [])} for x in rows]}


class Bill(BaseModel):
    what: str = Field(min_length=2, max_length=120)
    amount: int = Field(gt=0, le=10_000_000)
    team_id: int | None = None
    pay_back: bool = True
    receipt: str | None = None  # a photo or PDF, as base64
    receipt_name: str = Field("receipt", max_length=120)


@router.post("/events/{event_id}/expenses", status_code=201)
def send_bill(event_id: int, body: Bill, user: Me, db: DB, key: Key = None):
    e = get_event(db, user, event_id, *INSIDE)
    if event_role(db, user, e) == "faculty":
        raise forbidden("Only the event's team can send in bills.")
    if e.status in ("closed", "cancelled"):
        raise conflict("over", "This event is closed, so its money is on the record.")
    if body.team_id:
        get_or_404(db, EventTeam, body.team_id, "department", event_id=e.id)

    def work():
        x = Expense(event_id=e.id, by_id=user.id, what=body.what.strip(), amount=body.amount, team_id=body.team_id, pay_back=body.pay_back)
        db.add(x)
        db.flush()
        if body.receipt:
            keep(db, e.id, "expense", x.id, "receipt", body.receipt_name, body.receipt, user.id)
        tell(db, set(organisers(db, e)) - {user.id}, f"{user.name} sent a bill for {pdf.money(x.amount)}", x.what, link=f"/events/{e.id}/expenses", event_id=e.id)
        return {"id": x.id}

    return once(db, user, key, work)


def _bill(db, user: User, bill_id: int, area: bool = True) -> tuple[Expense, Event]:
    x = get_or_404(db, Expense, bill_id, "bill")
    e = need_area(db, user, x.event_id, "money") if area else get_event(db, user, x.event_id)
    db.refresh(x, with_for_update=True)  # two people pressing at once can't both decide it
    return x, e


class Answer(BaseModel):
    yes: bool
    line_id: int | None = None
    reason: str = Field("", max_length=300)


@router.post("/expenses/{bill_id}/decide")
def decide(bill_id: int, body: Answer, user: Me, db: DB):
    x, e = _bill(db, user, bill_id)
    if x.by_id == user.id:
        raise forbidden("Someone else has to check your own bill.")
    if x.status != "waiting":
        raise conflict("decided", "This bill already has an answer.")
    if body.yes:
        if not body.line_id:
            raise invalid("Pick the budget line it belongs to.")
        line = get_or_404(db, BudgetLine, body.line_id, "line", event_id=e.id, kind="expense")
        db.refresh(line, with_for_update=True)
        line.actual += x.amount
        x.line_id, x.status = line.id, "approved"
    else:
        if not body.reason.strip():
            raise invalid("Say why, so they know what to fix.")
        x.status = "rejected"
    x.reason, x.decided_by, x.decided_at = body.reason.strip(), user.id, now()
    audit(db, f"bill_{x.status}", "expense", x.id, f"{x.what}, {pdf.money(x.amount)}", actor_id=user.id, event_id=e.id)
    tell(db, [x.by_id], f"Your bill for {pdf.money(x.amount)} was {'approved' if body.yes else 'turned down'}", x.reason or x.what, link=f"/events/{e.id}/expenses", event_id=e.id)
    db.commit()
    return {"ok": True}


class PaidBack(BaseModel):
    note: str = Field("", max_length=120)


@router.post("/expenses/{bill_id}/paid")
def paid_back(bill_id: int, body: PaidBack, user: Me, db: DB):
    """Writes down that the money was handed over. Cleo itself never moves any."""
    x, e = _bill(db, user, bill_id)
    if x.status != "approved" or not x.pay_back:
        raise conflict("not_owed", "Nothing is owed on this bill.")
    if x.by_id == user.id:
        raise forbidden("Someone else has to mark your own bill as paid back.")
    x.status, x.paid_at, x.paid_note = "paid", now(), body.note.strip()
    audit(db, "bill_paid", "expense", x.id, f"{x.what}, {pdf.money(x.amount)}", actor_id=user.id, event_id=e.id)
    tell(db, [x.by_id], f"{pdf.money(x.amount)} was paid back to you", x.paid_note or x.what, link=f"/events/{e.id}/expenses", event_id=e.id)
    db.commit()
    return {"ok": True}


@router.delete("/expenses/{bill_id}")
def take_back(bill_id: int, user: Me, db: DB):
    x, _ = _bill(db, user, bill_id, area=False)
    if x.by_id != user.id:
        raise not_found("bill")
    if x.status not in ("waiting", "rejected"):
        raise conflict("decided", "It was approved, so it stays on the record.")
    for d in db.scalars(select(Document).where(Document.owner_type == "expense", Document.owner_id == x.id)):
        db.delete(d)
    db.delete(x)
    db.commit()
    return {"ok": True}


def _may_open(db, user: User, bill_id: int) -> None:
    x = get_or_404(db, Expense, bill_id, "file")
    e = get_event(db, user, x.event_id)
    if x.by_id != user.id and not may_run(db, user, e, "money") and event_role(db, user, e) != "faculty" and x.team_id not in _heads(db, user, e):
        raise not_found("file")


OWNERS["expense"] = _may_open


# ---- to take away

def _figures(db, e: Event) -> tuple[list[BudgetLine], dict, int]:
    lines = db.scalars(select(BudgetLine).where(BudgetLine.event_id == e.id).order_by(BudgetLine.kind.desc(), BudgetLine.id)).all()
    teams = dict(db.execute(select(EventTeam.id, EventTeam.name).where(EventTeam.event_id == e.id)).all())
    return lines, teams, db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.event_id == e.id, Payment.status == "paid"))


def plain(v) -> str:
    """A spreadsheet runs a cell that starts with one of these, so it's made into text first."""
    return f"'{v}" if str(v)[:1] in "=+-@\t\r" and str(v)[:1] else str(v)


@download("money-csv")
def money_csv(db, user: User, item: int):
    e = need_area(db, user, item, "money", look=True)

    def make() -> bytes:
        lines, teams, tickets = _figures(db, e)
        out = StringIO()
        w = csv.writer(out)
        w.writerow(["Type", "What", "Department", "Category", "Planned", "Real", "Difference", "Status", "By", "Date"])
        for x in lines:
            w.writerow(["Money in" if x.kind == "income" else "Spending", plain(x.label), plain(teams.get(x.team_id, "")), x.category, x.planned, x.actual, x.planned - x.actual, "", "", ""])
        if tickets:
            w.writerow(["Money in", "Tickets and extras", "", "tickets", "", tickets, "", "", "", ""])
        rows = db.scalars(select(Expense).where(Expense.event_id == e.id).order_by(Expense.id)).all()
        who = names(db, [x.by_id for x in rows])
        for x in rows:
            w.writerow(["Bill", plain(x.what), plain(teams.get(x.team_id, "")), "", "", x.amount, "", SAID[x.status], plain(who[x.by_id]), pdf.day(x.created_at)])
        return b"\xef\xbb\xbf" + out.getvalue().encode()  # the mark tells Excel it's UTF-8
    return f"{e.name} money.csv", "text/csv", make


@download("money-pdf")
def money_pdf(db, user: User, item: int):
    e = need_area(db, user, item, "money", look=True)

    def make() -> bytes:
        lines, teams, tickets = _figures(db, e)
        m = pdf.money
        side = lambda k: [x for x in lines if x.kind == k]
        total = lambda k, col: sum(getattr(x, col) for x in side(k))
        story = [pdf.p("Money summary", pdf.H1), pdf.p(f"{e.name}, {pdf.day(e.starts_at)}. Printed {pdf.day(now())}."), pdf.Spacer(1, 6),
                 pdf.facts([("Planned to spend", m(total("expense", "planned"))), ("Really spent", m(total("expense", "actual"))), ("Money in", m(total("income", "actual") + tickets)),
                            ("Left over" if (left := total("income", "actual") + tickets - total("expense", "actual")) >= 0 else "Short by", m(abs(left)))])]
        for title, k in (("Spending", "expense"), ("Money coming in", "income")):
            if side(k):
                story += [pdf.p(title, pdf.H2), pdf.table(["What", "Department", "Planned", "Real", "Difference"], [[x.label, teams.get(x.team_id, ""), m(x.planned), m(x.actual), m(x.planned - x.actual)] for x in side(k)], [4, 3, 2, 2, 2], (2, 3, 4))]
        if shares := report.spent_by_team(db, e):
            story += [pdf.p("By department", pdf.H2), pdf.table(["Department", "Given", "Spent", "Used"], [[s["name"], m(s["planned"]), m(s["spent"]), f"{round(100 * s['spent'] / s['planned'])}%" if s["planned"] else ""] for s in shares], [4, 2, 2, 1.5], (1, 2, 3))]
        rows = db.scalars(select(Expense).where(Expense.event_id == e.id).order_by(Expense.id)).all()
        if rows:
            who = names(db, [x.by_id for x in rows])
            story += [pdf.p("Bills", pdf.H2), pdf.table(["What", "From", "Amount", "Answer"], [[x.what, who[x.by_id], m(x.amount), SAID[x.status]] for x in rows], [5, 3, 2, 2], (2,))]
        if db.scalar(select(Payment.id).where(Payment.event_id == e.id).limit(1)):
            story.append(pdf.p("Ticket money in Cleo is practice money.", pdf.SMALL))
        return pdf.page(db.get(Institution, e.institution_id), f"Money summary, {e.name}", story, club=db.get(Club, e.club_id).name, foot=f"{e.name}. Figures come from Cleo's records.")
    return f"{e.name} money.pdf", "application/pdf", make
