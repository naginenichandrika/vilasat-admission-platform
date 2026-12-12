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
```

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
account and credentials are verified. See `INTEGRATION_GUIDE.md`.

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
-- must include 001..006
```

**Rollback:** `npm run migrate:prod -- --down 006_workday_end.sql` restores the
previous workday end. `npm run migrate:prod -- --down 005_operations.sql` drops
operational tables and columns; take a snapshot first. Prefer forward-fix
migrations for production.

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
- If volume grows, move to a queue system (e.g. BullMQ) — documented upgrade path,
  not currently implemented.

---

## 7. Post-deploy verification

1. `GET /healthz` → ok (DB + Redis).
2. `GET /v1/plans` → prices.
3. Login flow works over HTTPS (cookie `Secure`, `HttpOnly`, `SameSite`).
4. `GET /v1/integrations/status` shows expected providers and `live` flags.
5. Create a student, record an outcome, confirm metrics update.
6. Confirm `/v1/me/access` and the working-hours gate behave for a counsellor.
7. Send a test webhook with a bad signature → 401.
8. Check logs for scheduler errors and migration version.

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
- [ ] Webhook secrets set and rotated.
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
