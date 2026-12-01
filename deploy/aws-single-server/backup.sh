#!/bin/bash
# Nightly logical backup to S3 (kept 14 days by a bucket lifecycle rule). Installed in /etc/cron.d by bootstrap.sh.
set -euo pipefail
cd /opt/tijiarat
BUCKET=$(cat bucket)
STAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
docker compose exec -T postgres pg_dump -U tijiarat --no-owner tijiarat | gzip -9 | aws s3 cp - "s3://$BUCKET/backups/tijiarat-$STAMP.sql.gz" --only-show-errors
echo "backup written: backups/tijiarat-$STAMP.sql.gz"
