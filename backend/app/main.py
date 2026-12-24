from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text

from . import worker
from .api import calendar, campus, care, certificates, chat, clubs, committee, comms, events, files, fun, hospitality, identity, media, memory, operations, ops_extras, papers, payments, permits, photos, questions, radio, reach, registrations, reports, spending, sponsors, stock
from .core.config import settings
from .core.db import SessionLocal
from .core.errors import install


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.demo_mode:
        from .seed import seed_if_empty

        seed_if_empty()
    stop = worker.start() if settings.run_worker else None
    yield
    if stop:
        stop.set()


app = FastAPI(title="Cleo API", lifespan=lifespan)
install(app)
for module in (identity, campus, committee, clubs, comms, radio, ops_extras, registrations, operations, memory, photos, chat, care, fun, payments, permits, questions, reach, papers, calendar, reports, media, stock, spending, sponsors, hospitality, certificates, files):
    app.include_router(module.router)
for extra in (events.router, events.approvals_router, events.bookings_router):
    app.include_router(extra)


@app.get("/health")
def health():
    with SessionLocal() as db:
        db.execute(text("select 1"))
    return {"ok": True}
