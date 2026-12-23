"""Tests run against a real Postgres, because the constraints and locks are part of what is being tested."""
import os

os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://cleo:cleo@localhost:5432/cleo_test")
os.environ["RUN_WORKER"] = "false"
os.environ["DEMO_MODE"] = "true"

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app import seed
from app.api.identity import _attempts
from app.core.db import SessionLocal
from app.main import app


@pytest.fixture(scope="session", autouse=True)
def schema():
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture(autouse=True)
def fresh_data(request):
    if "client" in request.fixturenames or "db" in request.fixturenames or "as_" in request.fixturenames:
        seed.reset()
        _attempts.clear()


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


class Caller:
    """Calls the API as one person."""

    def __init__(self, client: TestClient, email: str | None):
        self.client, self.headers = client, {}
        if email:
            r = client.post("/auth/login", json={"email": email, "password": seed.PASSWORD})
            assert r.status_code == 200, r.text
            self.headers = {"Authorization": f"Bearer {r.json()['token']}"}
            client.cookies.clear()

    def __call__(self, method: str, path: str, expect: int | None = None, headers=None, **kw):
        r = self.client.request(method, path, headers={**self.headers, **(headers or {})}, **kw)
        if expect:
            assert r.status_code == expect, f"{method} {path}: {r.status_code} {r.text}"
            return r.json()
        return r


@pytest.fixture
def as_():
    client = TestClient(app)
    return lambda name=None: Caller(client, f"{name}@demo.cleo" if name else None)
