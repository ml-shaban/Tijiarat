#!/bin/bash
# Idempotent deploy, run on the server (by bootstrap.sh or `aws ssm send-command`).  Usage: deploy.sh <image-tag>
set -euo pipefail
cd /opt/tijiarat
REGION=ap-southeast-2
TAG="${1:?usage: deploy.sh <image-tag>}"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REGISTRY="$ACCOUNT.dkr.ecr.$REGION.amazonaws.com"
export API_IMAGE="$REGISTRY/tijiarat-api:$TAG"

# Refresh config files from S3 (the bucket is the source of truth for deploy/).
BUCKET=$(cat /opt/tijiarat/bucket)
aws s3 cp "s3://$BUCKET/deploy/docker-compose.yml" docker-compose.yml --only-show-errors
aws s3 cp "s3://$BUCKET/deploy/Caddyfile" Caddyfile --only-show-errors
aws s3 cp "s3://$BUCKET/deploy/backup.sh" backup.sh --only-show-errors && chmod +x backup.sh

# Secrets come from SSM Parameter Store; .env is root-only and never leaves this machine.
param() { aws ssm get-parameter --region "$REGION" --with-decryption --name "/tijiarat/prod/$1" --query Parameter.Value --output text; }
POSTGRES_PASSWORD=$(param POSTGRES_PASSWORD)
umask 077
cat > .env <<ENV
NODE_ENV=production
PORT=3000
LOG_LEVEL=info
TRUST_PROXY=1
CORS_ORIGINS=https://tijiarat.nextbridgeintelligence.com,https://seller.tijiarat.nextbridgeintelligence.com,https://agent.tijiarat.nextbridgeintelligence.com,https://admin.tijiarat.nextbridgeintelligence.com
DATABASE_URL=postgresql://tijiarat:$POSTGRES_PASSWORD@postgres:5432/tijiarat?schema=public&connection_limit=10
REDIS_URL=redis://redis:6379
JWT_ACCESS_SECRET=$(param JWT_ACCESS_SECRET)
OTP_PEPPER=$(param OTP_PEPPER)
SMS_PROVIDER=sns
EMAIL_PROVIDER=ses
PUSH_PROVIDER=disabled
AWS_REGION=$REGION
EMAIL_FROM=Tijiarat <no-reply@nextbridgeintelligence.com>
S3_BUCKET=$BUCKET
S3_REGION=$REGION
S3_PUBLIC_BASE_URL=$(cat /opt/tijiarat/public-base-url)
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
ENV
umask 022

aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY" >/dev/null
docker compose pull api
docker compose up -d postgres redis
# Migrations first, with the NEW image; abort the rollout if they fail.
docker compose run --rm --no-deps api npx prisma migrate deploy
docker compose up -d --remove-orphans
echo "deployed $API_IMAGE"
docker image prune -f >/dev/null
