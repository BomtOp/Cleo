"""All settings come from the environment, so nothing secret lives in the code."""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://cleo:cleo@localhost:5432/cleo"
    web_origin: str = "http://localhost:3000"
    session_days: int = 14
    cookie_secure: bool = False
    # Demo mode adds one-tap demo logins, Chaos Lab and the reset button.
    demo_mode: bool = True
    run_worker: bool = True
    campus_tz: str = "Asia/Kolkata"  # for times written into sentences; screens use the reader's own zone
    # Optional. With a key, Ask Cleo answers through Claude; without one it matches words.
    anthropic_api_key: str = ""
    # Without SMTP settings, email notifications are recorded as "skipped", never as sent.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "cleo@example.org"
    # Optional Web Push (VAPID) keys. When set, alerts and shift offers push even with the tab closed.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:cleo@example.org"


settings = Settings()
# Hosts hand out postgres:// or postgresql:// URLs; SQLAlchemy needs the driver name too.
for prefix in ("postgres://", "postgresql://"):
    if settings.database_url.startswith(prefix):
        settings.database_url = settings.database_url.replace(prefix, "postgresql+psycopg://", 1)
