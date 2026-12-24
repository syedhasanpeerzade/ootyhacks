"""Database configuration and session management for the Biodiversity Monitoring Platform.

Supports Supabase (PostgreSQL via pure-Python pg8000) when DATABASE_URL is set in
backend/.env, and falls back to local SQLite when DATABASE_URL is omitted.
"""

import os
import ssl
from pathlib import Path
from typing import Any, Generator
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(BASE_DIR / ".env")


def build_engine_config(raw_url: str | None) -> tuple[str, dict[str, Any], dict[str, Any]]:
    """Normalize a database URL (Supabase/PostgreSQL or SQLite) and return (url, connect_args, engine_kwargs)."""
    url = (raw_url or "").strip()
    if not url:
        sqlite_url = f"sqlite:///{(DATA_DIR / 'biodiversity.db').as_posix()}"
        return sqlite_url, {"check_same_thread": False}, {}

    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}, {}

    if url.startswith("postgres://") or url.startswith("postgresql://") or url.startswith("postgresql+"):
        parsed = urlsplit(url)
        query_items = dict(parse_qsl(parsed.query, keep_blank_values=True))
        ssl_mode = query_items.pop("sslmode", "").lower()
        # Strip Prisma-only query parameters that pg8000.connect() rejects.
        query_items.pop("pgbouncer", None)

        # pg8000 is pure-Python (works under strict Windows Application Control) and takes ssl_context instead of sslmode.
        clean_query = urlencode(query_items)
        normalized = urlunsplit(
            ("postgresql+pg8000", parsed.netloc, parsed.path, clean_query, parsed.fragment)
        )

        connect_args: dict[str, Any] = {}
        host = (parsed.hostname or "").lower()
        if ssl_mode != "disable" and host not in {"localhost", "127.0.0.1"}:
            ctx = ssl.create_default_context()
            if ssl_mode == "require":
                # Standard libpq sslmode=require encrypts transport without OS CA verification (required for Supabase pooler).
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            connect_args["ssl_context"] = ctx

        engine_kwargs: dict[str, Any] = {
            "pool_pre_ping": True,
            "pool_recycle": 300,
        }
        return normalized, connect_args, engine_kwargs

    return url, {}, {"pool_pre_ping": True}


DATABASE_URL, _connect_args, _engine_kwargs = build_engine_config(os.getenv("DATABASE_URL"))
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine = create_engine(
    DATABASE_URL,
    connect_args=_connect_args,
    future=True,
    **_engine_kwargs,
)

if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
        """Enable foreign key constraints on SQLite connections."""
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency that yields a database session and closes it afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create all database tables defined on Base metadata."""
    # Import models so SQLAlchemy registers them on Base.metadata before create_all.
    import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
