#!/usr/bin/env python3
"""Nightly database backup → Cloudflare R2 (runs inside the api container).

Dump: pg_dump $DATABASE_URL | gzip → R2 key arym-backups/<UTC-timestamp>.sql.gz
Retention: deletes arym-backups/* older than BACKUP_RETENTION_DAYS (default 7).

Env required: DATABASE_URL, R2_ENDPOINT, R2_BUCKET_NAME, R2_ACCESS_KEY_ID,
R2_SECRET_ACCESS_KEY. Optional: BACKUP_RETENTION_DAYS.

Cron example (on the VPS, from /opt/arym):
  15 3 * * * cd /opt/arym && docker compose run --rm -T api python scripts/backup_db_to_r2.py >> /var/log/arym-backup.log 2>&1
"""
from __future__ import annotations

import datetime
import gzip
import os
import subprocess
import sys

try:
    import boto3
    from botocore.client import Config
except ImportError:
    sys.exit("boto3 missing — run inside the api image (docker compose run --rm api python scripts/backup_db_to_r2.py)")


def main() -> int:
    for name in ("DATABASE_URL", "R2_ENDPOINT", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
        if not os.environ.get(name):
            sys.exit(f"missing env: {name}")

    retention_days = int(os.environ.get("BACKUP_RETENTION_DAYS", "7"))

    dump = subprocess.run(
        ["pg_dump", "--no-owner", "--no-privileges", os.environ["DATABASE_URL"]],
        capture_output=True,
        check=True,
    )
    if not dump.stdout:
        sys.exit("pg_dump produced an empty dump — aborting (nothing uploaded)")

    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d-%H%M")
    key = f"arym-backups/{stamp}.sql.gz"
    body = gzip.compress(dump.stdout)

    s3 = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        config=Config(signature_version="s3v4"),
    )
    s3.put_object(Bucket=os.environ["R2_BUCKET_NAME"], Key=key, Body=body, ContentType="application/gzip")
    print(f"uploaded {key} ({len(body)} bytes)")

    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=retention_days)
    resp = s3.list_objects_v2(Bucket=os.environ["R2_BUCKET_NAME"], Prefix="arym-backups/")
    deleted = []
    for obj in resp.get("Contents", []):
        if obj["LastModified"] < cutoff:
            s3.delete_object(Bucket=os.environ["R2_BUCKET_NAME"], Key=obj["Key"])
            deleted.append(obj["Key"])
    if deleted:
        print(f"retention: deleted {len(deleted)} old backup(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
