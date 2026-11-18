"""Database engine + session + declarative base.

SQLite is a LOCAL-DEV/TEST convenience (and lets migrations be exercised in
CI sandboxes); production must run PostgreSQL — enforced by settings.validate().
"""
from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.settings import settings

_is_memory = settings.database_url in ("sqlite://", "sqlite:///:memory:")
connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args=connect_args,
    future=True,
    poolclass=StaticPool if _is_memory else None,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


@event.listens_for(engine, "connect")
def _fk_pragma(dbapi_connection, _connection_record) -> None:  # noqa: ANN001
    # SQLite doesn't enforce FKs unless asked; Postgres always does.
    if settings.database_url.startswith("sqlite"):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
