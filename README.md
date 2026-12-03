# Tijiarat

| Directory | What it is | Local | Production |
|---|---|---|---|
| `backend/` | NestJS API ([its README](backend/README.md)) | :3000 | api.tijiarat.nextbridgeintelligence.com |
| `web/` | Public marketplace | :3200 | tijiarat.nextbridgeintelligence.com |
| `seller/` | Seller dashboard | :3201 | seller.tijiarat.nextbridgeintelligence.com |
| `agent/` | Agent / moderator dashboard | :3202 | agent.tijiarat.nextbridgeintelligence.com |
| `admin/` | Admin dashboard | :3203 | admin.tijiarat.nextbridgeintelligence.com |
| `shared/` | Design system, API client, sign-in and permissions used by all four apps | | |

Each dashboard is its own subdomain, so it lives at the root path (`seller.…/`, not `/seller`).

## Run locally

Node 22 is required; the commands below use Docker.

```bash
# API (first time: see backend/README.md)
cd backend && docker compose --profile app up -d api && cd ..

# Frontends
docker compose run --rm --no-deps web npm install
docker compose up -d                       # web, seller, agent, admin

# Checks
docker compose run --rm --no-deps web sh -c "npm run typecheck && npm run lint && npm test && npm run build"
```

The API's `CORS_ORIGINS` must list the four frontend origins (see `backend/.env.example`).

## How sign-in works

- Each app has its own `/api/session/{login,register,verify-otp,refresh,logout}` routes. They keep the access and refresh tokens
  in httpOnly cookies. The browser holds only the 15-minute access token, in memory, and calls the API directly with it.
- Web and seller share one sign-in (cookie on the parent domain). Seller forwards its session calls to web so only one
  process ever rotates that refresh token. Agent and admin have separate, host-only cookies.
- Route protection has three layers: `src/proxy.ts` (no cookie, no page), `<RequireAuth minRole>` (real account and
  role), and the API, which enforces every request.
- A successful refresh is remembered in memory for 20 s so parallel tabs don't revoke the session. This assumes one
  instance per app.

## Production

All four apps are live on one server next to the API. Steps, resources and rollback:
[deploy/aws-single-server/README.md](deploy/aws-single-server/README.md).

`Dockerfile` builds one app per image; its build defaults are the production domains:

```bash
docker build --build-arg APP=web -t tijiarat-web .      # APP = web | seller | agent | admin
```

| App | Environment (set in `deploy/aws-single-server/docker-compose.yml`) |
|---|---|
| all | `API_INTERNAL_URL=http://api:3000/api/v1` |
| web, seller (build) | `NEXT_PUBLIC_MEDIA_URL` = the API's `S3_PUBLIC_BASE_URL` (defaults to the CloudFront domain) |
| web | `SESSION_COOKIE_DOMAIN=.tijiarat.nextbridgeintelligence.com`, `SESSION_TRUSTED_ORIGINS=https://seller.tijiarat.nextbridgeintelligence.com` |
| seller | `SESSION_COOKIE_DOMAIN` as web (it names the cookie), `SESSION_DELEGATE_URL=http://web:3000` |

The apps must only be reachable through Caddy, because they trust its `X-Forwarded-For` header.

API coverage and backend gaps: [docs/FRONTEND_API_MAP.md](docs/FRONTEND_API_MAP.md).
