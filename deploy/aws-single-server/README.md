# Budget single-server deployment (AWS, ap-southeast-2)

What is running (created 2026-12-02 with the AWS CLI; no IaC yet):

| Resource | Identifier |
|---|---|
| EC2 `t3.small`, Amazon Linux 2023, 30 GB encrypted gp3, IMDSv2 required, termination protection on, **no SSH** (use SSM) | `i-07812cae31d0f261a` |
| Elastic IP (the DNS A record points here) | `52.64.163.3` (`eipalloc-0f14fe708b7364003`) |
| Security group (80/tcp, 443/tcp+udp from anywhere; nothing else) | `sg-056fb77c98f5e8477` |
| ECR repository (immutable tags, keeps last 10) | `906372887877.dkr.ecr.ap-southeast-2.amazonaws.com/tijiarat-api` |
| ECR repository for the four web apps, tags `<app>-<sha>` (keeps last 20) | `906372887877.dkr.ecr.ap-southeast-2.amazonaws.com/tijiarat-frontend` |
| Web hostnames (Namecheap A records -> Elastic IP, HTTPS by Caddy) | `tijiarat.`, `seller.tijiarat.`, `agent.tijiarat.`, `admin.tijiarat.nextbridgeintelligence.com` |
| S3 bucket (private, versioned; `uploads/` expires after 1 day, `backups/` after 14) | `tijiarat-media-906372887877-apse2` |
| CloudFront distribution for `media/*` only (OAC) | `ED0EQ0IC96VT7` = `https://d3u2yyapkgysw2.cloudfront.net` |
| IAM role / instance profile | `tijiarat-server` |
| Secrets (SSM SecureString) | `/tijiarat/prod/{JWT_ACCESS_SECRET,OTP_PEPPER,POSTGRES_PASSWORD,SEED_ADMIN_PASSWORD}` |
| API hostname | `api.tijiarat.nextbridgeintelligence.com` (Namecheap A record -> Elastic IP; HTTPS by Caddy / Let's Encrypt) |

On the server (2 GB; about 940 MB free with all apps idle), `/opt/tijiarat` holds `docker-compose.yml`, `Caddyfile`, `.env` (root-only, rebuilt from SSM on every deploy), scripts. Stack: Caddy, API, four Next.js apps (256 MB limit each), Postgres 16, Redis 7 (noeviction, AOF).
Providers: SMS = SNS, email = SES, push = `disabled`. Both SNS (SMS sandbox) and SES (sandbox) still need AWS-side setup before real users get messages.

## Deploy a new version

```bash
TAG=$(git rev-parse --short HEAD)     # tags are immutable: never reuse one
REG=906372887877.dkr.ecr.ap-southeast-2.amazonaws.com
aws ecr get-login-password --profile tijiarat --region ap-southeast-2 | docker login --username AWS --password-stdin $REG
# API
docker build --target prod -t $REG/tijiarat-api:$TAG backend && docker push $REG/tijiarat-api:$TAG
# Web apps (all four share one frontend tag; the Dockerfile defaults are the production URLs)
for a in web seller agent admin; do docker build --build-arg APP=$a -t $REG/tijiarat-frontend:$a-$TAG . && docker push $REG/tijiarat-frontend:$a-$TAG; done
for f in docker-compose.yml Caddyfile deploy.sh backup.sh; do aws s3 cp deploy/aws-single-server/$f s3://tijiarat-media-906372887877-apse2/deploy/$f --profile tijiarat --region ap-southeast-2; done
aws ssm send-command --profile tijiarat --region ap-southeast-2 --instance-ids i-07812cae31d0f261a \
  --document-name AWS-RunShellScript --parameters "commands=[\"aws s3 cp s3://tijiarat-media-906372887877-apse2/deploy/deploy.sh /opt/tijiarat/deploy.sh --region ap-southeast-2 && bash /opt/tijiarat/deploy.sh $TAG $TAG </dev/null\"]"
```
To deploy only the API, skip the web builds and run `deploy.sh $TAG` (the running web apps are kept).
`deploy.sh` pulls the images, runs `prisma migrate deploy` with the new API image first (the rollout stops if it fails), then restarts what changed. Expect a few seconds of downtime (single instance).
Rollback: run `deploy.sh <previous-api-tag> <previous-frontend-tag>`; never roll the database back.
`deploy.sh` writes `.env` from an unquoted heredoc: never put backticks or `$(...)` in its comments.

## Operate

- Shell: `aws ssm start-session --target i-07812cae31d0f261a --profile tijiarat --region ap-southeast-2` (needs the Session Manager plugin) or `aws ssm send-command` as above. Always pass `</dev/null` to docker commands inside scripts.
- Logs: `docker compose logs -f api` (or `web`, `seller`, `agent`, `admin`, `caddy`) in `/opt/tijiarat`. Deploy log: `/var/log/tijiarat-bootstrap.log`.
- Backups: nightly 03:00 UTC `pg_dump` to `s3://.../backups/` (14 days). Restore: `aws s3 cp <file> - | gunzip | docker compose exec -T postgres psql -U tijiarat tijiarat` into an empty database. Until 2026-12-03 the nightly job failed and uploaded empty files; fixed, and the script now refuses incomplete dumps. **Restore is untested**; test it before relying on it. Consider EBS snapshots (Data Lifecycle Manager) as a second layer.
- Switch on push later: set `PUSH_PROVIDER=fcm` and `FCM_SERVICE_ACCOUNT_JSON` (store it in SSM as `/tijiarat/prod/FCM_SERVICE_ACCOUNT_JSON`, add both lines to the `.env` block in `deploy.sh`, redeploy).
- First super admin: `admin@nextbridgeintelligence.com`. Its password was changed on 2026-12-03, so the generated value in SSM (`/tijiarat/prod/SEED_ADMIN_PASSWORD`) no longer works.

## Limits of this setup (vs docs/DEPLOYMENT.md)

Single instance = no high availability; Postgres and Redis share the host and its disk; patching the OS is manual (`dnf update`); a reboot or deploy is a brief outage; S3 CORS allows POST from any origin (uploads are still protected by the signed policy) and can be narrowed to the real web origin.
Estimated cost about US$20-25/month (t3.small, 30 GB disk, public IPv4, small S3/CloudFront/ECR): an estimate, check Cost Explorer after a week.
