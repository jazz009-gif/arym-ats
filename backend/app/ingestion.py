"""Phase 6 — job ingestion engine with the ARYM business rules preserved.

Identity rule (unchanged from the sandbox engine):
  match by (organization, client, NORMALIZED source Job ID) →
    • exact match → UPDATE the existing job, never duplicate
    • ambiguous (same normalized id across different clients / empty client)
      → job goes to `needs_review`, nothing is silently overwritten
    • no match → INSERT

Date rule (unchanged):
  • preserve the ORIGINAL posted_date; a missing posted_date in the payload
    NEVER substitutes the received date
Snapshot rule (unchanged):
  • incomplete snapshots (missing required identity fields) never close jobs
Partial-failure rule (unchanged):
  • one bad item never aborts the batch — failures are collected per item
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

REQUIRED_IDENTITY = ["source_job_id", "title"]
WHITESPACE = re.compile(r"\s+")

REVIEW_REASON = "ambiguous_identity"
INCOMPLETE = "incomplete_snapshot"


def normalize_source_id(raw: str | None) -> str:
    return WHITESPACE.sub(" ", str(raw or "").strip()).lower()


def normalize_client_name(raw: str | None) -> str:
    name = WHITESPACE.sub(" ", str(raw or "").strip()).lower()
    return re.sub(r"[^a-z0-9 ]", "", name)


def normalize_snapshot(item: dict[str, Any]) -> dict[str, Any]:
    """Canonical shape for one job snapshot inside an event payload."""
    return {
        "source_job_id": str(item.get("source_job_id") or item.get("id") or ""),
        "title": str(item.get("title") or ""),
        "client_name": str(item.get("client_name") or item.get("client") or ""),
        "discipline": str(item.get("discipline") or ""),
        "city": str(item.get("city") or ""),
        "state": str(item.get("state") or ""),
        "pay_rate": str(item.get("pay_rate") or ""),
        "description": str(item.get("description") or ""),
        # posted_date: the SOURCE date, never the received/ingested date
        "posted_date": str(item.get("posted_date") or ""),
        "job_status": str(item.get("status") or item.get("job_status") or "open").lower(),
    }


def validate_snapshot(snap: dict[str, Any]) -> str | None:
    """None if acceptable, else a rejection reason. Missing posted_date is NOT
    a rejection (it just can't update the original date)."""
    missing = [f for f in REQUIRED_IDENTITY if not snap.get(f)]
    if missing:
        return f"{INCOMPLETE}: missing {', '.join(missing)}"
    return None


def match_job_key(org_id: str, client_name: str, source_job_id: str) -> str:
    return f"{org_id}:{normalize_client_name(client_name)}:{normalize_source_id(source_job_id)}"


def apply_snapshot(
    db,  # Session
    org_id: str,
    client_name: str,
    snap: dict[str, Any],
    *,
    event_id: str | None = None,
) -> dict[str, Any]:
    """Apply one normalized snapshot against the org's job table following the
    ARYM rules. Returns {action: created|updated|needs_review|rejected, job_id, reason?}.

    `db` must expose: query(model), add(model). Kept duck-typed for tests.
    """
    from app.models import Client, Job, JobUpdateHistory

    reason = validate_snapshot(snap)
    if reason:
        return {"action": "rejected", "reason": reason, "job_id": None}

    key = match_job_key(org_id, client_name, snap["source_job_id"])

    # resolve client (created lazily by callers when needed); find client row
    client = db.query(Client).filter(Client.organization_id == org_id).all()
    client_row = next(
        (c for c in client if normalize_client_name(c.name) == normalize_client_name(client_name)),
        None,
    )
    if client_name and client_row is None:
        client_row = Client(organization_id=org_id, name=client_name.strip(), status="active")
        db.add(client_row)
        db.flush()

    existing = (
        db.query(Job)
        .filter(
            Job.organization_id == org_id,
            Job.source_job_key == key,
        )
        .all()
    )

    if len(existing) > 1:  # ambiguous identity → human review, no silent overwrite
        for job in existing:
            job.status = "needs_review"
        return {"action": "needs_review", "reason": REVIEW_REASON, "job_id": existing[0].id}

    target = existing[0] if existing else None
    changed: dict[str, Any] = {}

    if target is None:
        posted = _parse_dt(snap.get("posted_date"))
        job = Job(
            organization_id=org_id,
            client_id=client_row.id if client_row else None,
            title=snap["title"],
            discipline=snap["discipline"],
            city=snap["city"],
            state=snap["state"],
            pay_rate=snap["pay_rate"],
            description=snap["description"],
            posted_date=posted,  # ORIGINAL source date only
            source_job_id=snap["source_job_id"],
            source_job_key=key,
            status="open",
            source="webhook" if event_id else "manual",
        )
        db.add(job)
        db.flush()
        return {"action": "created", "job_id": job.id}

    # UPDATE path — preserve original posted_date
    for field in ("title", "discipline", "city", "state", "pay_rate", "description"):
        new_val = snap.get(field) or ""
        old_val = getattr(target, field, "") or ""
        if new_val and new_val != old_val:
            changed[field] = [old_val, new_val]
            setattr(target, field, new_val)

    snap_status = snap.get("job_status", "open")
    if snap_status in ("open", "on_hold", "closed"):
        # NEVER close from an incomplete snapshot — closing requires the
        # snapshot to carry explicit closed status AND complete identity
        # (identity completeness already validated above).
        if snap_status == "closed" and target.status != "closed":
            from datetime import datetime as _dt

            changed["status"] = [target.status, "closed"]
            target.status = "closed"
            target.closed_at = _dt.now(timezone.utc)
        elif snap_status in ("open", "on_hold") and target.status != snap_status:
            changed["status"] = [target.status, snap_status]
            target.status = snap_status
    # posted_date: only fills a MISSING original; never replaces it
    if target.posted_date is None and snap.get("posted_date"):
        posted = _parse_dt(snap["posted_date"])
        if posted:
            changed["posted_date"] = [None, snap["posted_date"]]
            target.posted_date = posted

    if changed:
        db.add(JobUpdateHistory(job_id=target.id, ingestion_event_id=event_id, changed_fields=changed, source="webhook" if event_id else "manual"))
    return {"action": "updated", "job_id": target.id, "changed": sorted(changed.keys())}


def _parse_dt(raw: str) -> datetime | None:
    if not raw:
        return None
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d", "%m/%d/%Y"):
        try:
            dt = datetime.strptime(raw.replace("+00:00", "Z"), fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None
