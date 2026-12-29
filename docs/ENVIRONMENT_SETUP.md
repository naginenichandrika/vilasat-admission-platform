# Environment Setup

## 1. Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 22+ (tested on 26) | API declares `>=22` |
| npm | 10+ | lockfiles are committed |
| PostgreSQL | 16 | local install or Docker |
| Redis | 7 | sessions and rate limits |
| Docker Desktop | optional | provides the bundled compose stack |
| Git | any | repository is a local git repo |

The API **refuses to start** without reachable PostgreSQL and Redis.

---

## 2. Repository layout

```
admi/
├─ apps/
│  ├─ api/    Fastify API, migrations, tests
│  ├─ web/    React + Vite SPA
│  └─ docker-compose.yml
├─ docs/      this documentation set
└─ package.json
```

---

## 3. Start PostgreSQL and Redis

### Option A — Docker (recommended)

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps
docker compose up -d
```

PostgreSQL is published on host port **55432** (not 5432) to avoid clashing with a
local server. Redis uses 6379.

### Option B — local services

Create a database and user matching `apps/api/.env`, or edit `DATABASE_URL`:

```
postgres://vilasat:local-development-only@localhost:55432/vilasat
```

Ensure Redis is running at `redis://localhost:6379`.

---

## 4. Configure the API

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
Copy-Item .env.example .env
```

Minimum required values:

| Variable | Example |
| --- | --- |
| `DATABASE_URL` | `postgres://vilasat:local-development-only@localhost:55432/vilasat` |
| `REDIS_URL` | `redis://localhost:6379` |
| `APP_ORIGIN` | `http://localhost:5173` |
| `EMAIL_CODE_SECRET` | 32+ random characters |
| `COOKIE_SECURE` | `false` locally, `true` over HTTPS |
| `ALLOW_ORG_REGISTRATION` | `bootstrap` (default: first org only), `false` (closed), `true` (open) |
| `EMAIL_NOTIFICATIONS_ENABLED` | `true` by default; operational emails no-op without Gmail |

Everything else is optional; unset integrations fall back to safe mocks. See
`INTEGRATION_GUIDE.md`, `CREDENTIAL_HANDOVER.md` and `apps/api/.env.example`
for the full list. `scripts/check-integration-env.ps1` (run from the repo root)
checks credential presence/shape without printing values.

> **Email:** registration, password resets and invitations need `GMAIL_USER` +
> `GMAIL_APP_PASSWORD` (a Google App Password, not the account password). Without
> them, the API cannot send codes; use an already-seeded account for local
> testing. QA fixtures and `.test` addresses never receive real email, even when
> Gmail is configured.

---

## 5. Install, migrate, run

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
npm install
npm run migrate
npm run dev
```

- `npm run migrate` applies 001 → 007 in order (includes
  `004_billing_payments.sql` and `007_feature_completion.sql`).
- Health check: <http://localhost:8080/healthz>
- API listens on `PORT` (default 8080).

Useful migration commands:

```powershell
npm run migrate                 # apply all pending
npm run migrate -- 005_operations.sql   # apply up to a specific file (runner order still enforced)
npm run migrate -- --down       # roll back the latest applied migration
npm run migrate -- --down 006_workday_end.sql
npm run migrate -- --down 007_feature_completion.sql
npm run migrate -- --down 005_operations.sql
```

> `006` only restores the previous workday end; the `007` down path removes
> feature-completion schema additions; the `005` down path is destructive, so
> back up first and prefer forward fixes.

---

## 6. Configure and run the web app

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\web
npm install
```

`apps/web/.env`:

```
VITE_API_BASE_URL=http://localhost:8080
```

```powershell
npm run dev
```

Open <http://localhost:5173>.

### Demo mode vs API mode

| `VITE_API_BASE_URL` | Behaviour |
| --- | --- |
| empty | Browser-only demo. Legacy screens use localStorage; the new **Students, Colleges, Performance, Working hours, Integrations** screens show "server-backed mode is required". |
| set | Full API mode: real auth, tenant workspace, and the operational screens. |

Demo mode never simulates a live call or message delivery.

---

## 7. Create the first account

1. Open the web app in API mode.
2. Register an organization while registration is enabled (`bootstrap` allows
   the first organization); retrieve the email verification code from the API
   console/log if email is not configured. After the first organization exists,
   set `ALLOW_ORG_REGISTRATION=false` to keep public signup closed.
3. Sign in as the owner and invite counsellors from Team.
4. Platform admin provisioning is backend-only (the single-organization web
   workspace hides platform-admin routes/nav and rejects `platform_admin`
   sessions). If a backend operator account is still needed:

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
$env:PLATFORM_ADMIN_EMAIL = "admin@vilasatai.com"
$env:PLATFORM_ADMIN_NAME = "Vilasat Admin"
$secure = Read-Host "Password" -AsSecureString
$env:PLATFORM_ADMIN_PASSWORD = (New-Object System.Net.NetworkCredential("", $secure)).Password
npm run create:platform-admin
Remove-Item Env:PLATFORM_ADMIN_EMAIL, Env:PLATFORM_ADMIN_NAME, Env:PLATFORM_ADMIN_PASSWORD
```

---

## 8. Roles

| Role | Local testing notes |
| --- | --- |
| `owner` | Created by registration |
| `admin` | Invite via Team |
| `admission_manager` | Set role in DB or extend the invite flow; behaves like admin for operations |
| `counselor` | Invite via Team; sees own students and performance |
| `platform_admin` | Provisioned with the command above |

To change a role locally:

```sql
UPDATE users SET role = 'admission_manager' WHERE email = 'manager@example.com';
```

The role check constraint allows `owner`, `admin`, `admission_manager`,
`counselor`, `platform_admin`.

---

## 9. Background jobs

`JOBS_ENABLED=true` (default) starts the scheduler in the API process.

| Variable | Default | Meaning |
| --- | --- | --- |
| `JOBS_ENABLED` | `true` | Start scheduler |
| `JOBS_POLL_SECONDS` | `60` | Tick interval |

Each tick takes a Postgres advisory lock, so multiple API replicas are safe.
To run jobs only on a worker, set `JOBS_ENABLED=false` on web-facing replicas and
`true` on the worker.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| API exits on boot | Database/Redis unreachable; check URLs and that containers are up. |
| `004` tables missing | You are on the old runner; pull the new `migrate.ts` and re-run. |
| Login works but new pages say "server-backed mode required" | `VITE_API_BASE_URL` not set or web app not restarted after editing `.env`. |
| `403` when saving outside hours | Working-hours policy is `read_only`/`restricted`. Check `/v1/me/access`; adjust schedule or policy as admin. |
| `Could not connect to the API` | CORS `APP_ORIGIN` mismatch or API down. |
| Registration email not received | Gmail App Password missing/invalid, or code printed to API log in development. |
| Migration says already applied but table missing | Inspect `schema_migrations`; a partially applied legacy DB may need manual repair, then re-run. |
| `fastify` type errors after install | Corrupted install; delete `node_modules/fastify` and reinstall. |
