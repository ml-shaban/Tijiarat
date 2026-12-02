#!/bin/bash
# Nightly logical backup to S3 (kept 14 days by a bucket lifecycle rule). Installed in /etc/cron.d by bootstrap.sh.
set -euo pipefail
cd /opt/tijiarat
BUCKET=$(cat bucket)
STAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
# Dump to a file first: piping straight into S3 left an empty "backup" behind whenever the dump failed.
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
docker compose exec -T postgres pg_dump -U tijiarat --no-owner tijiarat | gzip -9 > "$TMP"
gunzip -c "$TMP" | grep -c "PostgreSQL database dump complete" >/dev/null || { echo "backup FAILED: incomplete dump" >&2; exit 1; }
aws s3 cp "$TMP" "s3://$BUCKET/backups/tijiarat-$STAMP.sql.gz" --only-show-errors
echo "backup written: backups/tijiarat-$STAMP.sql.gz"
