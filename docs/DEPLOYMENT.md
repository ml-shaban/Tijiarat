# AWS deployment guide

Reference architecture for a first production launch. The application is a stateless container (state lives in PostgreSQL, Redis and S3), so it scales
horizontally behind a load balancer. Everything below is a *recommendation*: the repo ships the image, the CI/CD workflows and the configuration contract;
it does not ship Terraform/CDK. The deploy workflow and the AWS adapters have **not been run against a real AWS account** (see "First deploy checklist").

```
Clients ──► CloudFront ──► S3 (media/ only, via OAC)            Clients ──► WAF ──► ALB ──► ECS Fargate (API x2+)
                                                                                              │  │  │
                                                                                 RDS PostgreSQL 16  ElastiCache Redis 7  S3 (uploads/ private + media/)
                                                                                              └── SES · SNS · FCM (outbound)
```

## 1. Network and data stores

| Component | Setting |
|---|---|
| VPC | 2+ AZs; ALB in public subnets, ECS tasks and data stores in private subnets; NAT gateway (or VPC endpoints for S3/ECR/Logs/Secrets plus NAT for SES/SNS/FCM egress) |
| RDS PostgreSQL **16** | Multi-AZ, encrypted, automated backups (>= 7 days) + PITR, `rds.force_ssl=1`. Needs the `pg_trgm` and `unaccent` extensions; the first migration runs `CREATE EXTENSION`, so the migration user must be allowed to (RDS: `rds_superuser` / the master user). Start with `db.t4g.medium`; connection budget = tasks x `connection_limit` (default 10 in the URL), keep the total below ~80% of `max_connections` or add RDS Proxy |
| ElastiCache Redis **7** | Replication group, encrypted in transit (`REDIS_URL=rediss://...`) and at rest. Parameter `maxmemory-policy=noeviction` is **required** (BullMQ queues live here; an evicting policy silently loses jobs). It also holds rate-limit counters, OTPs, caches and the Socket.IO adapter, so treat it as important but rebuildable: losing it logs nobody out (sessions are in Postgres) but drops queued notifications |
| S3 | One bucket, versioning on, block all public access. Prefix `uploads/` = raw private uploads: lifecycle rule **expire after 1 day**. Prefix `media/` = processed images, served through CloudFront with Origin Access Control (bucket policy allows only `media/*` to CloudFront). Bucket CORS must allow `POST` from your web origins (browser uploads go straight to S3). Set `S3_PUBLIC_BASE_URL` to the CloudFront domain (`https://...`, no trailing slash) |

## 2. Container and ECS

- Image: `docker build --target prod -t tijiarat-api .` (non-root, health check on `/api/v1/health/live`). Push to ECR (enable scan on push, immutable tags: the deploy workflow tags with the git SHA).
- Fargate task: 0.5 vCPU / 1 GB is a sensible start (image processing with `sharp` is the memory hot spot: raise to 1 vCPU / 2 GB if uploads are heavy). `desiredCount >= 2` across AZs.
- ALB target group health check: `GET /api/v1/health/ready` (checks Postgres and Redis), interval 15 s, healthy 2, unhealthy 3. Deregistration delay 30 s (the app drains and exits in < 1 s on SIGTERM; `stopTimeout` 30).
- ALB idle timeout 60 s is fine (Node keep-alive is 65 s). **WebSockets**: ALB supports them natively. Run clients with `transports: ['websocket']`; if you must allow long-polling, enable target-group stickiness (`lb_cookie`, 1 day), otherwise polling requests land on instances that do not know the session.
- The API process also runs the BullMQ workers (notifications + maintenance jobs). BullMQ guarantees each scheduled job runs on one instance at a time, so scaling out is safe.
  If push/email volume grows, run a second service with the same image and a `WORKERS_ONLY` style entrypoint (not implemented yet; see Operations).
- Logs: awslogs driver to CloudWatch Logs (JSON, one line per request, with `req.id` = the `X-Request-Id` clients see). Retention 30-90 days.
- Autoscaling: target tracking on CPU 60% and ALB `RequestCountPerTarget`.

## 3. Configuration

Non-secret values go in the task definition `environment`; secrets in **Secrets Manager** (or SSM SecureString) referenced from `secrets`. The full list with comments is `.env.example`.

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `TRUST_PROXY` | `1` (ALB). **Required** or every client shares one rate-limit bucket (the app logs a warning at boot if left 0) |
| `CORS_ORIGINS` | your web origins, comma separated, never `*` |
| `SWAGGER_ENABLED` | unset (off). Set `true` only on staging |
| `DATABASE_URL` (secret) | `postgresql://user:pass@rds-endpoint:5432/tijiarat?schema=public&connection_limit=10&sslmode=require` |
| `REDIS_URL` (secret) | `rediss://:<auth>@elasticache-endpoint:6379` |
| `JWT_ACCESS_SECRET` (secret) | `openssl rand -base64 48` (>= 32 chars; unique per environment; different from `OTP_PEPPER`) |
| `OTP_PEPPER` (secret) | `openssl rand -base64 24` |
| `SMS_PROVIDER` / `EMAIL_PROVIDER` / `PUSH_PROVIDER` | `sns` / `ses` / `fcm` (the app refuses to boot with `console`) |
| `AWS_REGION` | e.g. `ap-south-1` (SNS/SES) |
| `EMAIL_FROM` | a verified SES identity, e.g. `Tijiarat <no-reply@yourdomain.com>` |
| `FCM_SERVICE_ACCOUNT_JSON` (secret) | Firebase service-account key (JSON or base64 of it) |
| `S3_BUCKET`, `S3_REGION` | your bucket and region |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | **leave unset**: the task role is used |
| `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_AUTO_CREATE_BUCKET` | unset / `false` / `false` |
| `S3_PUBLIC_BASE_URL` | `https://<cloudfront-domain>` |
| `THROTTLE_LIMIT`, `AUTH_THROTTLE_LIMIT` | defaults (100 and 10 per minute per IP) are a starting point; raise if many users share one carrier NAT |

**Task role** (least privilege): `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on `arn:aws:s3:::<bucket>/*` and `s3:ListBucket` on the bucket;
`ses:SendEmail` (restrict to the verified identity ARN); `sns:Publish` (direct-to-phone SMS requires resource `*`). **Execution role**: ECR pull, CloudWatch Logs, read the specific secrets.

## 4. Migrations and release flow

1. CI (`.github/workflows/ci.yml`) runs on every PR: build, unit + e2e tests against real Postgres/Redis/MinIO, schema-drift check, dependency audit, production image build + checks.
2. Tag a release (`git tag v1.2.0 && git push --tags`) -> `.github/workflows/deploy.yml`: build and push the image (tag = commit SHA), register a new task definition revision,
   run **`npx prisma migrate deploy` as a one-off ECS task with the new image** (the deploy stops if it exits non-zero), then update the service and wait for it to stabilize.
3. Migrations must stay **backward compatible with the previous release** (add columns/tables first, remove old ones in a later release), because old and new tasks overlap during a rolling deploy.
4. Rollback: re-deploy the previous task definition (`aws ecs update-service --task-definition <previous>`). Do not roll the database back; fix forward with a new migration.
5. GitHub setup for the workflow: an IAM role trusted by GitHub OIDC (`token.actions.githubusercontent.com`, restricted to this repo and `refs/tags/v*`) with ECR push, `ecs:RegisterTaskDefinition`, `ecs:RunTask`,
   `ecs:UpdateService`, `ecs:Describe*`, `iam:PassRole` for the two task roles. Repository **secret** `AWS_DEPLOY_ROLE_ARN`; **variables** `AWS_REGION`, `ECR_REPOSITORY`, `ECS_CLUSTER`, `ECS_SERVICE`,
   `ECS_TASK_FAMILY`, `ECS_SUBNETS`, `ECS_SECURITY_GROUPS`. Add required reviewers to the `production` GitHub environment. The task definition's first container must be named `api`.

## 5. First deploy checklist

- [ ] Create the first super admin: run the seed once with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (>= 12 chars) against production **from a trusted machine or a one-off task with `ts-node` available** (the prod image omits dev tooling: simplest is to run `npm run prisma:seed` locally with `DATABASE_URL` pointed at RDS through a bastion/SSM tunnel), then rotate that password. The seed also loads categories and Pakistan locations and is idempotent.
- [ ] SES: verify the domain (DKIM/SPF), request production access (out of the sandbox). SNS SMS: request a spending limit increase and an origination identity/sender ID for Pakistan; check country rules.
- [ ] Send one real push, email and SMS from staging with the real adapters (they are only unit-tested with mocks in this repo).
- [ ] Confirm `GET /api/v1/health/ready` is healthy behind the ALB, `GET /api/docs` is 404, and a request without a token to `/api/v1/admin/users` is 401.
- [ ] Confirm `X-Forwarded-For` produces real client IPs in logs (`TRUST_PROXY=1`).
- [ ] Alarms (see Operations): 5xx rate, p95 latency, task restarts, RDS CPU/connections/free storage, Redis memory, DLQ-style growth of failed BullMQ jobs.
- [ ] Restore test: restore the latest RDS snapshot to a new instance and run `prisma migrate status` against it.
