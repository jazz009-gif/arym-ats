#!/usr/bin/env python3
"""Restore a database backup from R2 into $DATABASE_URL.

DANGER: this overwrites schema + data in the target database.
Runs inside the api container (psql is installed in the image).

Usage:
  docker compose run --rm api python scripts/restore_db_from_r2.py            # shows latest backup, no restore
  docker compose run --rm api python scripts/restore_db_from_r2.py --key arym-backups/2026-11-20-0315.sql.gz --yes
"""
from __future__ import annotations

import argparse
import gzip
import os
import subprocess
import sys

import boto3
from botocore.client import Config


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--key", default=None, help="R2 object key; default = newest arym-backups/*")
    parser.add_argument("--yes", action="store_true", help="confirm the destructive restore")
    args = parser.parse_args()

    for name in ("DATABASE_URL", "R2_ENDPOINT", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
        if not os.environ.get(name):
            sys.exit(f"missing env: {name}")

    s3 = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        config=Config(signature_version="s3v4"),
    )

    key = args.key
    if not key:
        resp = s3.list_objects_v2(Bucket=os.environ["R2_BUCKET_NAME"], Prefix="arym-backups/")
        items = list(resp.get("Contents", []))
        if not items:
            sys.exit("no backups found under arym-backups/")
        key = max(items, key=lambda o: o["LastModified"])["Key"]
        print(f"latest backup: {key}  (re-run with --key {key} --yes to restore)")

    if not args.yes:
        print("\nDRY RUN — nothing restored. Add --yes to overwrite the target database.")
        return 0

    print(f"restoring {key} → $DATABASE_URL …")
    obj = s3.get_object(Bucket=os.environ["R2_BUCKET_NAME"], Key=key)
    sql = gzip.decompress(obj["Body"].read())
    subprocess.run(["psql", os.environ["DATABASE_URL"]], input=sql, check=True)
    print("restore complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
