from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy 2.0 ORM models."""


def normalize_async_database_url(database_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize SQLite or Neon/Postgres URLs into async driver form and connect_args."""
    url = database_url.strip()
    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parsed = urlsplit(url)
    connect_args: dict[str, Any] = {}
    kept_params: list[tuple[str, str]] = []
    for key, val in parse_qsl(parsed.query, keep_blank_values=True):
        lower = key.lower()
        if lower == "sslmode":
            if val.lower() in {"require", "verify-ca", "verify-full"}:
                connect_args["ssl"] = True
            elif val.lower() == "disable":
                connect_args["ssl"] = False
        elif lower == "channel_binding":
            # asyncpg does not accept libpq channel_binding query param
            continue
        else:
            kept_params.append((key, val))

    normalized = urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlencode(kept_params), parsed.fragment)
    )
    return normalized, connect_args


def create_async_engine_for_url(database_url: str) -> AsyncEngine:
    """Build a dual-driver async engine configured for SQLite WAL or Neon PostgreSQL."""
    normalized_url, connect_args = normalize_async_database_url(database_url)
    is_sqlite = normalized_url.startswith("sqlite")
    kwargs: dict[str, Any] = {"echo": False}

    if is_sqlite:
        kwargs["connect_args"] = connect_args
    else:
        kwargs.update(
            {
                "pool_pre_ping": True,
                "pool_recycle": 300,
                "pool_use_lifo": True,
            }
        )
        if connect_args:
            kwargs["connect_args"] = connect_args

    engine = create_async_engine(normalized_url, **kwargs)

    if is_sqlite:
        @event.listens_for(engine.sync_engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


settings = get_settings()
engine = create_async_engine_for_url(settings.database_url)
async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency yielding an async database session."""
    async with async_session_factory() as session:
        yield session
