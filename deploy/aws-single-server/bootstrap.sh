#!/bin/bash
# EC2 user-data for Amazon Linux 2023 (x86_64). Args are baked in by the launch command: BUCKET, PUBLIC_BASE_URL, IMAGE_TAG.
set -euxo pipefail
exec > >(tee /var/log/tijiarat-bootstrap.log) 2>&1
BUCKET="__BUCKET__"; PUBLIC_BASE_URL="__PUBLIC_BASE_URL__"; IMAGE_TAG="__IMAGE_TAG__"

dnf install -y docker cronie
systemctl enable --now docker crond
mkdir -p /usr/local/lib/docker/cli-plugins
curl -fsSL https://github.com/docker/compose/releases/download/v2.29.7/docker-compose-linux-x86_64 -o /usr/local/lib/docker/cli-plugins/docker-compose
chmod +x /usr/local/lib/docker/cli-plugins/docker-compose

# 2 GB swap as a safety net on a 2 GB host (image processing can spike)
if [ ! -f /swapfile ]; then fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile; swapon /swapfile; echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi

mkdir -p /opt/tijiarat && cd /opt/tijiarat
echo "$BUCKET" > bucket; echo "$PUBLIC_BASE_URL" > public-base-url
aws s3 cp "s3://$BUCKET/deploy/deploy.sh" deploy.sh --only-show-errors && chmod +x deploy.sh
echo '0 3 * * * root /opt/tijiarat/backup.sh >> /var/log/tijiarat-backup.log 2>&1' > /etc/cron.d/tijiarat-backup
./deploy.sh "$IMAGE_TAG"
