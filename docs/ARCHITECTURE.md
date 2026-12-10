# Architecture

**System:** Vilasat Admission Assistant — multi-tenant admission operations platform
**Stack:** React 19 + Vite (web) · Fastify 5 + TypeScript (api) · PostgreSQL 16 · Redis 7

---

## 1. High-level shape

```
┌─────────────────────────────────────────────────────────────┐
│ Browser (React SPA)                                         │
│  App.tsx routing · pages/* server-backed screens            │
│  apiClient.ts (fetch, credentials: include, 15s timeout)    │
└──────────────────────────┬──────────────────────────────────┘
                           │ HTTPS / JSON, HTTP-only session cookie
┌──────────────────────────▼──────────────────────────────────┐
│ Fastify API                                                 │
│  auth · role/tenant authorisation · working-hours gate      │
│  route modules (students, colleges, campaigns, schedule,    │
│  analytics, integrations, followups, system)                │
│  services (pure domain logic)                               │
│  adapters (whatsapp, telephony, speech, storage)            │
│  scheduler (advisory-locked background jobs)                │
└───────────┬───────────────────────────────┬─────────────────┘
            │ pg                            │ redis
     ┌──────▼──────┐                 ┌──────▼──────┐
     │ PostgreSQL  │                 │   Redis     │
     │ domain data │                 │ sessions,   │
     │ audit, jobs │                 │ rate limits │
     └─────────────┘                 └─────────────┘
            │
     ┌──────▼──────────────────────────────────────┐
     │ External providers (gated by credentials)   │
     │ Meta WhatsApp · Exotel · Sarvam · Meta Ads  │
     │ S3-compatible storage                       │
     └─────────────────────────────────────────────┘
```

---

## 2. Request lifecycle

1. **CORS / cookie** — `@fastify/cors` with `credentials: true`, origin from
   `APP_ORIGIN`.
2. **Raw body retention** — the JSON parser stores `request.rawBody` so webhook
   handlers can verify HMAC over the exact bytes.
3. **Working-hours gate (`onRequest`)** — for authenticated counsellors only;
   skipped for health, auth, webhooks, access and heartbeat routes. Resolves the
   effective schedule and applies the organization policy.
4. **Route handler** — resolves session (`requireSession`), resolves the tenant
   (`resolveOrganizationId`), validates input with zod, checks role, executes SQL
   through the shared pool, writes an audit record for mutations, returns JSON.
5. **Error format** — `{ "error": "human readable message" }` with 4xx/5xx status.
   The web client surfaces `error` directly.

---

## 3. Server module map

```
apps/api/src/
├─ server.ts              composition root: plugins, hooks, all routes, scheduler
├─ config.ts              zod-parsed env + integrationStatus()
├─ migrate.ts             ordered, advisory-locked migration runner
├─ createPlatformAdmin.ts private platform-admin provisioning
├─ lib/
│  ├─ clients.ts          shared pg.Pool + redis client
│  ├─ authz.ts            session/tenant/role helpers, pagination
│  └─ audit.ts            writeAudit(pool, ...)
├─ services/
│  ├─ workingHours.ts     timezone evaluation, breaks, overnight, exceptions
│  ├─ retry.ts            max attempts + interval selection
│  ├─ scoring.ts          smoothed counsellor score
│  ├─ consent.ts          per-channel consent gate
│  ├─ metrics.ts          aggregation SQL
│  ├─ reports.ts          hourly snapshot builder
│  ├─ assignment.ts       workload-aware counsellor choice
│  ├─ schedule.ts         settings/schedule resolution + zod inputs
│  └─ accessGate.ts       schedule -> allow/read-only/block
├─ adapters/
│  ├─ types.ts            provider interfaces + error classes
│  ├─ whatsapp.ts         mock | Meta Cloud
│  ├─ telephony.ts        mock | Exotel
│  ├─ speech.ts           mock | Sarvam (analysis not implemented)
│  ├─ storage.ts          mock | S3-compatible
│  └─ index.ts            config-driven selection
├─ routes/
│  ├─ colleges.ts
│  ├─ campaigns.ts
│  ├─ students.ts
│  ├─ schedule.ts
│  ├─ analytics.ts
│  ├─ integrations.ts
│  ├─ followups.ts
│  └─ system.ts
└─ jobs/
   └─ scheduler.ts        advisory-locked periodic jobs
```

---

## 4. Web module map

```
apps/web/src/
├─ App.tsx        legacy demo + API-mode shell, navigation, workspace pages
├─ apiClient.ts   API_BASE_URL, API_MODE, apiRequest<T>()
├─ style.css      base styles + operational page styles
└─ pages/
   ├─ common.tsx          PageHeader, Dialog, Badge, Notice, formatters, ApiRequired
   ├─ StudentsPage.tsx    list, profile, preferences, consent, outcomes, messages
   ├─ CollegesPage.tsx    college/course catalogue, campaigns
   ├─ PerformancePage.tsx metrics, leaderboard, trends, hourly, notifications
   ├─ SchedulePage.tsx    org settings, team schedules, exceptions, access
   └─ IntegrationsPage.tsx provider status, integrations, webhooks, simulator
```

The legacy `App.tsx` pages (Leads, Campaigns, Calls, Appointments, Knowledge,
Compliance, Analytics, Plans, Platform pages) still operate on the JSONB workspace
in demo mode. New operational screens require API mode; when
`VITE_API_BASE_URL` is empty they render an explicit notice instead of pretending
data exists.

---

## 5. Authorisation and tenant isolation

Three independent layers, all server-side:

1. **Session** — `requireSession` reads the HTTP-only session cookie from Redis and
   loads the user. Unauthenticated requests get 401.
2. **Tenant** — `resolveOrganizationId` derives the organization from the session
   (never trusts a body-supplied id for non-platform admins) and rejects mismatches.
3. **Role** — `requireOrganizationRole([...])` enforces `owner`, `admin`,
   `admission_manager`, `counselor` or `platform_admin` per route.

Every new table carries `organization_id`; every query filters on it. Soft deletion
(`students.deleted_at`) keeps audit trails intact. The database constraint on
`users.role` was extended to include `admission_manager`.

Roles:

| Role | Typical capabilities |
| --- | --- |
| `owner` | Everything in the organization, including billing/team |
| `admin` | Operations, catalogue, schedules, integrations |
| `admission_manager` | Same operational scope as admin (mapped to Admin in UI) |
| `counselor` | Own students, call outcomes, consent, follow-ups, read-only performance |
| `platform_admin` | Cross-organization platform analytics and suspension |

---

## 6. Working-hours gate

Implemented as an `onRequest` hook in `server.ts`.

- Resolves the counsellor's effective schedule (individual override, else
  organization defaults) and any holiday/leave/custom-hours exception.
- Evaluates in the schedule timezone using `Intl.DateTimeFormat`, with correct
  handling of overnight windows and early-morning hours that belong to the previous
  day's shift.
- Policies:
  - `full_access` — always allowed;
  - `read_only` — safe methods allowed, mutations blocked with 403;
  - `restricted` — all operational requests blocked with 403.
- Admins/owners/platform admins are exempt.
- Fails open on an internal error so a transient DB problem cannot lock a tenant out;
  the failure is logged.
- Skipped paths: `/healthz`, `/v1/auth/*`, `/v1/webhooks/*`, `/v1/me/access`,
  `/v1/me/heartbeat`.

`GET /v1/me/access` exposes the same decision to the UI so the notice matches what
the API will do.

---

## 7. Provider adapter design

Adapters isolate external systems behind interfaces so the domain code never
depends on a vendor SDK and never fabricates success.

```
WhatsAppProvider.sendMessage(...) -> { providerMessageId, status }
TelephonyProvider.startCall(...)  -> { providerCallId, status, simulated? }
SpeechProvider.analyzeConversation(...) -> analysis   // Sarvam throws
StorageProvider.putObject(...)    -> { key, url? }
```

- Development defaults are `mock`.
- A mock WhatsApp send returns `mock-wa-<uuid>` and `status: 'queued'`/`sent` as a
  record only; nothing leaves the server.
- A mock call returns `mock-call-<uuid>` and `status: 'simulated'`.
- A misconfigured or unavailable provider raises
  `IntegrationUnavailableError` / `NotImplementedByProviderError`; the API returns an
  error rather than a fake success.
- `/v1/integrations/status` reports `live: true` only when a real provider is
  selected **and** every required credential is present.

---

## 8. Background jobs

`jobs/scheduler.ts` runs on an interval (`JOBS_POLL_SECONDS`, default 60s) when
`JOBS_ENABLED=true`.

Each tick acquires a Postgres advisory lock (`918273646`) so only one replica runs.
Jobs:

1. **Missed follow-ups** — mark overdue pending tasks `missed`, notify the owner.
2. **Retries** — materialise due retries from `students.next_retry_at`.
3. **WhatsApp queue** — send `queued` messages through the adapter, respecting
   consent and channel opt-outs.
4. **Hourly reports** — generate one snapshot per interval, idempotently;
   notify managers.

BullMQ was deliberately not added to avoid an unverified dependency install; the
advisory-lock scheduler is the documented upgrade path (see `DEPLOYMENT_GUIDE.md`).

---

## 9. Data flow examples

### Call outcome

```
POST /v1/students/:id/call-outcome
  -> validate outcome, accept consent check
  -> insert lead_interaction
  -> update students.status / call_status / rejection_reason
  -> retry policy (max attempts, intervals) sets next_retry_at or unresolved
  -> optional follow_up_tasks
  -> optional call_summaries draft (deterministic, no invented reasons)
  -> optional college preference + campaign association
  -> writeAudit
```

### WhatsApp send

```
POST /v1/students/:id/messages
  -> consent gate (channel whatsapp)
  -> insert whatsapp_messages status='queued' | 'suppressed'
  -> scheduler picks queued rows
  -> adapter.sendMessage (mock records / Meta sends)
  -> update status + provider id + error
```

---

## 10. Key architectural decisions

| Decision | Rationale |
| --- | --- |
| Keep JSONB workspace, add normalised operational tables | Avoids a risky rewrite of legacy screens while enabling real reporting. |
| Adapters + mocks | Lets the team integrate without lying about live capability. |
| Advisory-lock scheduler instead of BullMQ | No unverified dependency; single-replica safety is enough for the current scale. |
| Pure services + I/O in routes | Domain logic is testable without a database. |
| Additive front-end modules | Preserves demo mode and existing behaviour. |
| `admission_manager` as a real role | Client requirement; UI maps it to Admin scope. |
