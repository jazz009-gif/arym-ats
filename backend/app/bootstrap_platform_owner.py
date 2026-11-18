"""One-time bootstrap: create the first Platform Owner record.

Run ON the server (never exposes hashes; prompts for the password interactively):

    python -m app.bootstrap_platform_owner --email owner@yourats.com

Deny-by-default: agency logins can never reach platform routes — only rows in
platform_staff grant them, and this is the documented way to create the first.
"""
from __future__ import annotations

import argparse
import getpass
import sys


def main() -> int:
    parser = argparse.ArgumentParser(description="Create the first Platform Owner (platform_staff row)")
    parser.add_argument("--email", required=True)
    parser.add_argument("--title", default="owner", choices=["owner", "support", "engineering"])
    args = parser.parse_args()

    password = getpass.getpass("Platform Owner password (12+ chars): ")
    if len(password) < 12:
        print("refusing: password must be 12+ characters", file=sys.stderr)
        return 1
    confirm = getpass.getpass("Confirm password: ")
    if password != confirm:
        print("refusing: passwords do not match", file=sys.stderr)
        return 1

    from app.db import SessionLocal
    from app.models import PlatformStaff
    from app.security import hash_password

    db = SessionLocal()
    try:
        from sqlalchemy import select

        existing = db.scalar(select(PlatformStaff).where(PlatformStaff.email == args.email.lower()))
        if existing:
            print("refusing: this email already has a platform_staff row", file=sys.stderr)
            return 1
        db.add(PlatformStaff(email=args.email.lower(), display_name="Platform Owner",
                             password_hash=hash_password(password), title=args.title))
        db.commit()
        print(f"created platform_staff: {args.email} — enroll MFA on first login via /auth/mfa/start")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
