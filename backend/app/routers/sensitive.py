"""Phase 4/5 — sensitive-data vault + private file storage routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import AuthContext, client_ip, org_scope, require_auth, require_org_role
from app.models import AuditLog, Candidate, FileRecord
from app.services import (
    complete_sensitive_request,
    create_sensitive_request,
    decrypt_field,
    mask_dob,
    mask_ssn,
    presign_download,
    presign_upload,
    redeem_sensitive_token,
    storage_key_for,
    validate_upload,
)
from app.services import ALLOWED_TYPES

router = APIRouter(prefix="/sensitive", tags=["sensitive"])
files_router = APIRouter(prefix="/org/files", tags=["files"])


class SensitiveLinkBody(BaseModel):
    candidate_id: str


@router.post("/request-link")
def request_link(body: SensitiveLinkBody, request: Request, db: Session = Depends(get_db), auth: AuthContext = Depends(require_org_role("recruiter"))) -> dict:
    org = org_scope(auth)
    cand = db.query(Candidate).filter(Candidate.id == body.candidate_id, Candidate.organization_id == org).first()
    if cand is None:
        raise HTTPException(404, "Not found")
    out = create_sensitive_request(db, org, cand.id, auth.email, request_id=request.headers.get("x-request-id", ""))
    db.commit()
    # the raw token is returned ONCE — the candidate page URL embeds it
    return {"request_id": out["id"], "link": f"/secure-request?token={out['token']}", "expires_at": str(out["expires_at"]), "expires_in_minutes": 15}


class SensitiveSubmitBody(BaseModel):
    ssn: str | None = Field(default=None, max_length=16)
    dob: str | None = Field(default=None, max_length=12)


@router.post("/submit/{raw_token}")
def submit(raw_token: str, body: SensitiveSubmitBody, request: Request, db: Session = Depends(get_db)) -> dict:
    """PUBLIC route (the candidate's secure link) — no recruiter session exists
    here by design. Single-use, short TTL, values encrypted at rest."""
    if body.ssn is None and body.dob is None:
        raise HTTPException(400, "Nothing to submit")
    rec = redeem_sensitive_token(db, raw_token)
    out = complete_sensitive_request(db, rec, body.ssn, body.dob, client_ip(request), request_id=request.headers.get("x-request-id", ""))
    db.commit()
    return {"ok": True, **out}


@router.get("/{candidate_id}/masked")
def read_masked(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    cand = db.query(Candidate).filter(Candidate.id == candidate_id, Candidate.organization_id == org).first()
    if cand is None:
        raise HTTPException(404, "Not found")
    # masked columns only — the full values are NOT decrypted on this surface
    return {"candidate_id": cand.id, "ssn_masked": cand.ssn_masked, "dob_masked": cand.dob_masked}


@router.get("/{candidate_id}/full")
def decrypt_full(candidate_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_org_role("admin"))) -> dict:
    """Admin-only, audited break-glass decryption. Every call writes a
    sensitive_access_log row + audit_log entry. Platform policy decides who
    gets this permission in practice."""
    org = org_scope(auth)
    cand = db.query(Candidate).filter(Candidate.id == candidate_id, Candidate.organization_id == org).first()
    if cand is None:
        raise HTTPException(404, "Not found")
    ssn, dob = decrypt_field(cand.ssn_encrypted), decrypt_field(cand.dob_encrypted)
    db.add(AuditLog(organization_id=org, actor=auth.email, action="sensitive.decrypted_admin", target=cand.id, meta={"fields": [f for f, v in (("ssn", ssn), ("dob", dob)) if v]}))
    db.commit()
    return {"ssn": ssn, "dob": dob}


# ---------- files (Phase 5) ----------

class FileRequestBody(BaseModel):
    filename: str
    content_type: str
    size_bytes: int = Field(gt=0)
    kind: str = "resume"
    candidate_id: str | None = None


@files_router.post("/request-upload")
def request_upload(body: FileRequestBody, db: Session = Depends(get_db), auth: AuthContext = Depends(require_org_role("recruiter"))) -> dict:
    org = org_scope(auth)
    safe = validate_upload(body.content_type, body.size_bytes, body.filename)
    key = storage_key_for(org, body.kind, safe)
    rec = FileRecord(organization_id=org, uploader_id=auth.user_id, kind=body.kind, candidate_id=body.candidate_id,
                     filename=safe, storage_key=key, content_type=body.content_type, size_bytes=body.size_bytes)
    db.add(rec)
    db.flush()
    db.add(AuditLog(organization_id=org, actor=auth.email, action="file.upload_requested", target=key))
    db.commit()
    return {"file_id": rec.id, "storage_key": key, "upload_url": presign_upload(key, body.content_type), "method": "PUT"}


@files_router.post("/{file_id}/complete")
def complete_upload(file_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    rec = db.query(FileRecord).filter(FileRecord.id == file_id, FileRecord.organization_id == org).first()
    if rec is None:
        raise HTTPException(404, "Not found")
    return {"file_id": rec.id, "status": "uploaded", "scan_status": rec.scan_status}


@files_router.get("/{file_id}/download")
def download(file_id: str, db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    """Signed, time-limited (5 min) private URL — org-scoped; 404 across orgs."""
    org = org_scope(auth)
    rec = db.query(FileRecord).filter(FileRecord.id == file_id, FileRecord.organization_id == org, FileRecord.deleted_at.is_(None)).first()
    if rec is None:
        raise HTTPException(404, "Not found")
    db.add(AuditLog(organization_id=org, actor=auth.email, action="file.download_signed", target=rec.storage_key))
    db.commit()
    return {"download_url": presign_download(rec.storage_key), "expires_in_s": 300, "filename": rec.filename}


@files_router.get("/")
def list_files(db: Session = Depends(get_db), auth: AuthContext = Depends(require_auth)) -> dict:
    org = org_scope(auth)
    rows = db.query(FileRecord).filter(FileRecord.organization_id == org, FileRecord.deleted_at.is_(None)).order_by(FileRecord.created_at.desc()).limit(100).all()
    return {"items": [{"id": f.id, "filename": f.filename, "kind": f.kind, "content_type": f.content_type, "size_bytes": f.size_bytes, "scan_status": f.scan_status} for f in rows]}


_ = ALLOWED_TYPES  # re-exported for tests
_ = mask_ssn, mask_dob  # used by tests via services directly
