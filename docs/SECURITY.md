# Security review (Phase 8)

Scope: the whole API as of the Phase 8 commit. Method: code review of every module, automated route-level tests (`test/security.e2e-spec.ts`),
dependency audit, production-image smoke test. Items marked **Fixed** were found during this review.

## Controls in place

| Area | Control |
|---|---|
| Authentication | Argon2id passwords; 15-min JWT whose session and account status are re-checked in the database on every request; opaque, SHA-256-hashed, rotating refresh tokens with reuse detection; login lockout per identifier and per IP; OTPs hashed in Redis with attempt/resend/hourly caps |
| Authorization | Global deny-by-default guard (`@Public`/`@OptionalAuth` opt out), hierarchical roles read from the database, ownership checks in services, role-hierarchy rules for moderation (nobody acts on equal/higher roles or themselves), super-admin-only role changes |
| Input | Global validation pipe (whitelist + forbid unknown fields, so mass-assignment such as `role` in a signup body is a 400), HTML stripping on user text, 100 KB body limit, UUID pipes on ids, NUL bytes rejected |
| Injection | Prisma parameterization everywhere. Two raw-SQL spots reviewed: analytics interpolates only a whitelisted table name (validated by `@IsIn` plus a lookup table) and a numeric constant |
| Transport / headers | Helmet defaults, CORS allow-list (wildcard refused in production), `trust proxy` configurable, Socket.IO CORS from the same list, 16 KB socket message cap |
| Abuse | Redis-backed global throttle, stricter auth throttle, per-user chat/report/review/listing daily limits, max sockets per user |
| Secrets & config | Zod-validated env at boot; production refuses: placeholder secrets, identical JWT/OTP secrets, MinIO dev credentials, non-HTTPS public media URL, wildcard CORS, auto-create bucket, console SMS/push/email providers. Swagger is off in production unless enabled explicitly |
| Data exposure | Password/token hashes never selected into responses (tested on account endpoints); public profile has no email or phone; listing coordinates rounded to ~1 km; staff notes and report evidence never returned to regular users |
| Uploads | Presigned POST policy with size and content-type conditions; server re-validates real bytes (sharp), strips EXIF, re-encodes to WebP; raw uploads live in a private prefix |
| Logging | Pino with auth headers, passwords, OTPs and tokens redacted; per-request id returned as `X-Request-Id` |
| Auditability | Every privileged action writes `admin_audit_logs` (actor, action, target, metadata, IP); admin-only query endpoint |
| Containers | Non-root `node` user, health check, `npm prune --omit=dev`, graceful SIGTERM shutdown (verified: exits 0 in under a second) |
| CI | Route-level tests: every route needs a token unless allow-listed; every `/admin` route denies a normal user; schema drift check; critical-severity dependency gate |

## Findings

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | A NUL byte in a URL or JSON string made PostgreSQL reject the query and the API answered **500** (reproduced with `GET /listings/%00`) | Medium (error leak / log noise / cheap 500 generator) | **Fixed**: global middleware returns 400 |
| 2 | Production could not boot at all: only console SMS/push/email providers existed and production refuses them | Blocker | **Fixed**: SNS, SES and FCM adapters (unit-tested with mocks; see limits below) |
| 3 | Swagger UI defaulted to on in production | Low | **Fixed**: defaults to off when `NODE_ENV=production` |
| 4 | Static S3 keys were mandatory, forcing long-lived credentials into ECS task config | Medium | **Fixed**: keys optional, IAM task role supported |
| 5 | Prod image had no Prisma CLI (dev dependency pruned), so `migrate deploy` could not run from the image | Operational | **Fixed**: `prisma` is a runtime dependency |
| 6 | Node keep-alive (5 s) is shorter than an ALB idle timeout (60 s): sporadic 502s | Operational | **Fixed**: 65 s keep-alive, 66 s headers timeout |
| 7 | `zod` < 4.6.6 memory-exhaustion advisory | High (not reachable: only validates our own env) | **Fixed**: upgraded to 4.x |
| 8 | `prisma` CLI / `@prisma/config` / `effect` / `deepmerge-ts` advisories (4 high) | High per npm, **not reachable at runtime**: they live in the Prisma CLI config loader, which only runs `migrate`/`generate` on trusted input | **Accepted**: fix requires the Prisma 7/8 major upgrade; plan it as its own change. CI gates on *critical* only and prints the full report |
| 9 | Refresh-token race: two simultaneous refreshes with the same token revoke the session | By design (strict reuse detection) | Documented for client authors in `docs/API.md` |

## Known limitations and recommended next steps

- **Adapters not exercised against live services.** SNS, SES and FCM adapters are covered by unit tests with mocked clients only. Do one real send per channel in staging
  (SES also needs a verified domain and production access; SNS SMS needs an origination identity and may be sandboxed per account/country).
- No email verification or password-reset flows yet, so email notifications only reach addresses that were verified some other way. Highest-value product gap.
- No Google/Apple sign-in endpoints (the table exists); no endpoint to add or change a phone number.
- Per-IP throttling is only correct when `TRUST_PROXY` matches the real number of proxy hops (the app logs a warning in production when it is 0).
- Access tokens are bearer JWTs; clients must keep them out of logs and persistent storage where possible (use secure storage on mobile, memory on web).
- Add AWS WAF (managed rule groups + rate-based rule) in front of the ALB, and CloudTrail/GuardDuty at the account level. Out of scope for the app itself.
- Rotate `JWT_ACCESS_SECRET`: it is a single key; rotation signs everyone out (acceptable at 15-min token life; refresh tokens are independent). A `kid`-based multi-key scheme is the upgrade path.
- `npm audit` findings in dev-only tooling (`@nestjs/cli` -> `glob`/`minimatch`) are build-time only.
