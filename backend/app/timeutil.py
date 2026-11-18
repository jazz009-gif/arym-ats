"""Time helpers — SQLite round-trips drop tzinfo; every stored datetime is
compared through as_aware() so naive (UTC) and aware values never clash."""
from __future__ import annotations

from datetime import datetime, timezone


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
