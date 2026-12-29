# Deployment Guide

This guide covers deploying the API and web app to a production-like environment.
The existing AWS ECS/Fargate approach is retained; the same steps work on any
container host with PostgreSQL and Redis.

---

## 1. Production requirements

| Component | Requirement |
| --- | --- |
| API | Container from `apps/api/Dockerfile` (Node 22 alpine) |
| Web | Static build from `apps/web` (`npm run build` → `dist/`) |
| PostgreSQL | 16, private subnet, automated backups, `DATABASE_SSL=true` |
| Redis | 7, private, persistence enabled |
| TLS | HTTPS termination at the load balancer |
| Secrets | AWS Secrets Manager (or equivalent), injected at runtime |
| DNS | API and web hostnames |

---

## 2. Environment variables (production)

Required:

```
NODE_ENV=production
PORT=8080
APP_ORIGIN=https://app.example.com
DATABASE_URL=postgres://...          # with sslmode
DATABASE_SSL=true
REDIS_URL=rediss://...
COOKIE_SECURE=true
SESSION_TTL_SECONDS=43200
EMAIL_CODE_SECRET=<32+ random chars, unique>
GMAIL_USER=...
GMAIL_APP_PASSWORD=...
EMAIL_FROM_NAME=Vilasat
ALLOW_ORG_REGISTRATION=bootstrap   # bootstrap | false | true (see below)
EMAIL_NOTIFICATIONS_ENABLED=true   # operational emails; no-op without Gmail
```

Single-organization operation:

- `ALLOW_ORG_REGISTRATION=bootstrap` (default) allows creating the first
  organization only; once an organization exists, `/v1/auth/register` and
  `/v1/auth/verify-registration` reject new signups and the web app hides
  "Register your organization". Use `false` to close public registration
  explicitly after bootstrap, or `true` only if multi-organization signup is
  deliberately wanted. `GET /v1/auth/registration-status` returns `{ enabled }`.
- Owners add counsellors via Team invitations; the frontend hides platform-admin
  navigation/routes and rejects `platform_admin` sessions, and the
  subscription/plans UI is removed. Backend `/v1/plans`, `/v1/billing/*`,
  platform-admin routes and the Razorpay webhook remain for compatibility but
  are unused by the UI.
- `EMAIL_NOTIFICATIONS_ENABLED=true` queues operational emails (daily reports,
  reassignments, approvals) through an in-process retry queue (3 attempts).
  Transactional emails (verification/reset codes, invitations) require
  `GMAIL_USER` + `GMAIL_APP_PASSWORD`. Synthetic/reserved domains (`.test`,
  `.example`, `.invalid`, `localhost`, `example.com/.org/.net`) are always
  refused for email, even when Gmail is configured.

Billing (if enabled):

```
RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
RAZORPAY_PLAN_PILOT=...
RAZORPAY_PLAN_STANDARD=...
RAZORPAY_PLAN_PROFESSIONAL=...
```

Operations/jobs:

```
DEFAULT_ORG_TIMEZONE=Asia/Kolkata
JOBS_ENABLED=true            # set false on web replicas if using a dedicated worker
JOBS_POLL_SECONDS=60
```

Integrations: leave provider values at `mock`/`disabled` until the corresponding
account and credentials are verified. See `INTEGRATION_GUIDE.md` and
`CREDENTIAL_HANDOVER.md`; run `scripts/check-integration-env.ps1` to check
credential presence/format without printing values. S3 storage is currently
blocked in code until presigning is implemented.

> Production startup fails if `EMAIL_CODE_SECRET` is the development/example value.
> Configure `COOKIE_SECURE=true` behind HTTPS or sessions will not persist.

---

## 3. Database migration

Run migrations **once per release**, not from every replica.

```powershell
docker build -t vilasat-api .\apps\api
docker run --rm --env-file apps\api\.env.production vilasat-api npm run migrate:prod
```

On AWS, run the same command as a one-off ECS task using the task's secrets.
The runner takes an advisory lock, so an accidental concurrent run is safe but
still avoid it.

Verify:

```sql
SELECT version, applied_at FROM schema_migrations ORDER BY version;
-- must include 001..007
```

**Rollback:** `npm run migrate:prod -- --down 006_workday_end.sql` restores the
previous workday end. `npm run migrate:prod -- --down 007_feature_completion.sql`
removes the feature-completion schema additions (new columns/tables); take a
snapshot first and prefer forward-fix migrations in production. Avoid rolling
back `007` while code expecting the new columns/tables is still serving traffic.
`npm run migrate:prod -- --down 005_operations.sql` drops operational tables and
columns; take a snapshot first.

---

## 4. Deploy the API

```powershell
docker build -t vilasat-api .\apps\api
docker tag vilasat-api <registry>/vilasat-api:<tag>
docker push <registry>/vilasat-api:<tag>
```

ECS/Fargate task definition:

- image `<registry>/vilasat-api:<tag>`;
- secrets from Secrets Manager as environment variables;
- container port 8080;
- ALB target group health check `/healthz`;
- at least 2 replicas for availability;
- `JOBS_ENABLED=true` on one worker service, `false` on the web service if split.

Deploy the migration task first, then the new service revision.

---

## 5. Deploy the web app

The API base URL is compiled into the bundle.

```powershell
cd apps\web
$env:VITE_API_BASE_URL = "https://api.example.com"
npm ci
npm run build
```

Publish `apps/web/dist` to S3 + CloudFront, Netlify, Vercel or any static host.
Configure SPA fallback so unknown paths return `index.html`.

Staging and production **must** be separate builds; do not reuse a bundle built
against localhost.

---

## 6. Scheduler and scaling

- One scheduler tick at a time is guaranteed by a Postgres advisory lock
  (key `918273646`), so multiple replicas are safe.
- For cleaner separation, run one worker service with `JOBS_ENABLED=true` and set
  `JOBS_ENABLED=false` on web replicas.
- Jobs: missed follow-ups, retry materialisation, WhatsApp queue, hourly reports.
- For the single-consultancy target (1 owner + 50+ counsellors, 7,500 calls/day,
  15,000+ minutes/day), the synthetic local benchmark is `npm run benchmark:scale`
  in `apps/api` (seeds a throwaway org, measures API/report/export timings, then
  cleans up; it requires the API with mock overrides and refuses production).
- If volume grows, move to a queue system (e.g. BullMQ) — documented upgrade path,
  not currently implemented.

---

## 7. Post-deploy verification

1. `GET /healthz` → ok (DB + Redis).
2. `GET /v1/auth/registration-status` → `{ "enabled": false }` once the single
   organization exists (with `ALLOW_ORG_REGISTRATION=false` or `bootstrap`).
3. Login flow works over HTTPS (cookie `Secure`, `HttpOnly`, `SameSite`); a
   platform-admin login is rejected by the web workspace.
4. `GET /v1/integrations/status` shows expected providers and `live` flags;
   unverified providers must remain `mock`/`live: false`.
5. Create a student, record an outcome, confirm metrics update.
6. As owner/manager, check `GET /api/performance` and both CSV exports
   (`/v1/reports/export?from=&to=` and `/v1/students/export`); confirm downloads
   and `X-Export-Row-Count`, and that audit logs contain `reports.exported` /
   `students.exported`.
7. Confirm `/v1/me/access` and the working-hours gate behave for a counsellor;
   counsellor `/v1/students/export` returns only assigned students.
8. Send a test webhook with a bad signature → 401; an unconfigured secret → 503.
9. Check logs for scheduler errors and the migration version; confirm no
   unexpected email attempts for `.test` addresses.
10. With Gmail configured and an owner-approved real inbox, verify one
    transactional email (e.g. password reset) and one operational notification.

---

## 8. Backups and recovery

- Enable automated PostgreSQL snapshots and point-in-time recovery.
- Redis holds sessions only; loss logs users out but does not lose domain data.
- Take a manual snapshot before any `--down` migration.
- Export `audit_logs` periodically if retention requirements exceed DB backups.

---

## 9. Security checklist

- [ ] RDS/Redis not publicly accessible.
- [ ] Secrets only in Secrets Manager/task definition, never in images.
- [ ] `COOKIE_SECURE=true`, `APP_ORIGIN` exactly the web origin.
- [ ] HTTPS only; HSTS at the CDN/LB.
- [ ] Least-privilege DB user; no superuser for the app.
- [ ] Webhook secrets set and rotated (`TELEPHONY_WEBHOOK_SECRET`, `META_APP_SECRET`, `RAZORPAY_WEBHOOK_SECRET` if used, WhatsApp verify token).
- [ ] `ALLOW_ORG_REGISTRATION=false` (or `bootstrap`) for the single organization; public signup closed after owner is created.
- [ ] `EMAIL_CODE_SECRET` unique per environment; Gmail uses an App Password, not the account password.
- [ ] `scripts/check-integration-env.ps1` reports no unexpected `INCOMPLETE`/`BLOCKED` entries and no duplicate env keys.
- [ ] Live providers only switched on after owner-approved test targets and the checklist in `CREDENTIAL_HANDOVER.md`.
- [ ] Provider tokens scoped to the minimum permissions.
- [ ] Logs do not contain passwords, tokens or full phone numbers where avoidable.
- [ ] Rate limiting/monitoring on auth and webhook endpoints.
- [ ] Alerting on `/healthz` failures, 5xx rate, scheduler lag and migration errors.

---

## 10. Rollback strategy

1. Keep the previous task definition/image tag.
2. Roll back the service to the previous revision.
3. Roll back the web bundle to the previous build.
4. Only roll back migrations if the schema change is incompatible and you accept
   data loss; otherwise ship a forward-fix migration.
5. Re-run the post-deploy verification.
