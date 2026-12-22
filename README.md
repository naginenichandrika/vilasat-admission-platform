# Vilasat Admission Assistant

A multi-tenant admission operations platform for colleges, consultancies and schools.
It combines a React/Vite web app with a Fastify/TypeScript API, PostgreSQL and Redis.

## What it includes

- Email-code registration, login/logout, invitations and password reset
- Tenant-scoped workspaces and normalized operational data
- Students, college/course catalogue, campaigns and WhatsApp messaging queue
- Counsellor working hours, breaks, holidays and outside-hours policy
- Call outcomes, retry policy, follow-ups and consent history
- Performance metrics, leaderboard, hourly reports and notifications
- Provider adapters for WhatsApp, telephony, speech AI and object storage
- Razorpay subscription billing and platform administration
- Browser demo mode when no API URL is configured

## Repository layout

```
apps/
  api/    Fastify API, migrations, services, adapters, tests
  web/    React + Vite single-page app
docs/     Architecture, API, schema, setup, testing, deployment and team plans
```

## Quick start

```powershell
# 1. PostgreSQL + Redis
cd apps
docker compose up -d

# 2. API
cd api
Copy-Item .env.example .env    # set DATABASE_URL, REDIS_URL, APP_ORIGIN
npm install
npm run migrate
npm run dev

# 3. Web (new terminal)
cd apps/web
Copy-Item .env.example .env    # VITE_API_BASE_URL=http://localhost:8080
npm install
npm run dev
```

The API listens on `http://localhost:8080`; the web app on `http://localhost:5173`.
Without `VITE_API_BASE_URL`, the web app runs in browser-only demo mode.

## Verification

```powershell
cd apps/api
npm test        # 28 unit tests
npm run build

cd apps/web
npm run build
```

## Documentation

| Document | Purpose |
| --- | --- |
| `docs/ARCHITECTURE.md` | System design, request flow, authorization, jobs |
| `docs/DATABASE_SCHEMA.md` | Tables and migration notes |
| `docs/API_DOCUMENTATION.md` | Endpoints, roles and payloads |
| `docs/INTEGRATION_GUIDE.md` | WhatsApp, telephony, speech, Meta and storage |
| `docs/ENVIRONMENT_SETUP.md` | Local setup and troubleshooting |
| `docs/TESTING_GUIDE.md` | Tests and manual smoke checklist |
| `docs/QA_FIXTURES.md` | Local QA fixtures, roles and tenant-isolation checks |
| `docs/FRONTEND_VERIFICATION_2026-12-22.md` | Frontend bundle, error-boundary and browser verification |
| `docs/DEPLOYMENT_GUIDE.md` | Production deployment and rollback |
| `docs/PROJECT_AUDIT.md` | Pre-upgrade audit and risks |
| `docs/IMPLEMENTATION_ROADMAP.md` | Delivered phases and remaining work |
| `docs/CLIENT_REQUIREMENTS_TRACKER.md` | Requirement-by-requirement status |
| `docs/TEAM_WORK_PLAN.md` | Week-one plan for the three team members |
| `docs/TEAM_ASSIGNMENT_MESSAGES.md` | Copy-paste assignment messages |

## Live provider status

Development defaults are **mocks**. Mock calls are recorded as `simulated` and mock
messages are never delivered. Live WhatsApp / Exotel / Sarvam / Meta / S3 activation
is pending real credentials and provider testing. `GET /v1/integrations/status`
reports `live: true` only when a real provider is configured.

Never commit `.env` files or provider secrets. Use `apps/api/.env.example` as the
template.
