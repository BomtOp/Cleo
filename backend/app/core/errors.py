"""Domain errors, and the translation of database constraint violations into plain English.

The constraints are the last line of defence against races: two requests can both pass
the friendly check in Python, but only one can pass the constraint.
"""
from fastapi.exceptions import RequestValidationError
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str, **detail):
        super().__init__(message)
        self.status, self.code, self.message, self.detail = status, code, message, detail


def not_found(what: str) -> AppError:
    return AppError(404, "not_found", f"We couldn't find that {what}.")


def forbidden(message: str = "You don't have permission to do that.") -> AppError:
    return AppError(403, "forbidden", message)


def conflict(code: str, message: str, **detail) -> AppError:
    return AppError(409, code, message, **detail)


def invalid(message: str, **detail) -> AppError:
    return AppError(422, "invalid", message, **detail)


CONSTRAINTS = {
    "pk_squad_members": ("in_squad", "You're already in a squad. Leave it first."),
    "ex_assignments_no_overlap": ("person_busy", "That person was just booked for something else at the same time."),
    "uq_assignments_live_per_task": ("already_assigned", "That person is already on this task."),
    "ex_bookings_no_overlap": ("double_booking", "Someone else just booked that for an overlapping time."),
    "ex_applications_interviewer_free": ("interviewer_busy", "The interviewer already has an interview then."),
    "uq_registrations_event_id_user_id": ("already_registered", "You're already registered."),
    "uq_applications_drive_id_user_id": ("already_applied", "You've already applied."),
    "uq_club_memberships_club_id_user_id": ("already_member", "They're already in this club."),
    "uq_users_email": ("email_taken", "An account with that email already exists."),
    "uq_incidents_open_no_show": ("duplicate_incident", "This no-show has already been reported."),
}


def install(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError):
        return JSONResponse({"code": exc.code, "message": exc.message, "detail": exc.detail}, exc.status)

    @app.exception_handler(RequestValidationError)
    async def bad_input(_: Request, exc: RequestValidationError):
        """Our own checks already say what's wrong in plain words. The rest name the box to look at."""
        e = exc.errors()[0]
        box = next((str(x) for x in reversed(e["loc"]) if isinstance(x, str) and x not in ("body", "query", "path")), "").replace("_", " ")
        message = e["msg"].removeprefix("Value error, ") if e["type"] == "value_error" else f"Something isn't right with “{box}”. Check it and try again." if box else "Something you typed isn't right. Check it and try again."
        return JSONResponse({"code": "invalid", "message": message, "detail": {}}, 422)

    @app.exception_handler(IntegrityError)
    async def integrity_error(_: Request, exc: IntegrityError):
        name = getattr(getattr(exc.orig, "diag", None), "constraint_name", None) or ""
        code, message = CONSTRAINTS.get(name, ("conflict", "That clashes with something already saved."))
        return JSONResponse({"code": code, "message": message, "detail": {}}, 409)
