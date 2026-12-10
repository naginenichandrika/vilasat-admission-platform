# Project Audit — Vilasat Admission Assistant

**Audit date:** 10 December 2026
**Scope:** `C:\Users\sarav\Downloads\admi\admi`
**Auditor:** Implementation engineer (code audit performed against the working tree)

This document records the state of the application *before* the platform upgrade, the
gaps found, and the technical risks that shaped the implementation. The companion
`IMPLEMENTATION_ROADMAP.md` tracks what was delivered.

---

## 1. Executive summary

The original product was a **working single-tenant-style admission assistant demo** with
a solid authentication/billing foundation, wrapped in a large browser-only React
workspace. It could log in, store a tenant workspace, invite counsellors, take
Razorpay payments, and present a simulated "calling" experience.

It was **not** yet an admission operations platform. Specifically, it had:

- no student, college, course, campaign, schedule, consent, follow-up or reporting
  domain tables in PostgreSQL;
- no server-side authorisation beyond tenant membership and a few role checks;
- no working-hours enforcement;
- no retry policy derived from real call attempts;
- no provider abstraction for WhatsApp, telephony or speech — only partially wired
  Sarvam environment variables and a browser-side demo;
- a migration runner that silently skipped `004_billing_payments.sql`;
- a single 2,700-line `App.tsx` holding all UI state.

The upgrade keeps the existing auth, demo/API modes, multi-tenancy and billing
behaviour, and adds an operational backend plus five new server-backed screens.

---

## 2. Repository shape (before)

```
admi/
├─ apps/
│  ├─ api/            Fastify + TypeScript API (server.ts monolith)
│  │  ├─ migrations/  001..004 SQL files (004 never applied)
│  │  ├─ src/         server.ts, migrate.ts, config.ts, createPlatformAdmin.ts
│  │  └─ .env / .env.example
│  ├─ web/            React + Vite SPA
│  │  └─ src/         App.tsx (~2,700 lines), style.css, main.tsx
│  └─ docker-compose.yml  Postgres (host port 55432) + Redis
├─ package.json       empty placeholder
└─ node_modules/      root install artifacts
```

No repository was under version control. A git baseline was initialised as the first
action so every later change is reviewable and reversible.

---

## 3. Findings

### 3.1 Critical — migration `004` never ran

`src/migrate.ts` read a hard-coded list of two files (or only early versions), so
`004_billing_payments.sql` was not applied on new or existing databases. Any billing
code that assumed the `payments` table would fail at runtime.

**Resolution:** the runner now discovers every `NNN_*.sql` file in order, records
applied versions in `schema_migrations`, wraps each migration in a transaction, and
takes a Postgres advisory lock so two deploys cannot race. `--down` support reads an
optional `NNN_*.down.sql`.

### 3.2 Critical — no operational data model

The workspace was a single JSONB blob per organization (`workspaces.data`). That was
adequate for a demo, but it cannot support:

- tenant-isolated student records with soft deletion and deduplication;
- college/course catalogues;
- relational call outcomes, assignments and consent history;
- SQL aggregation for performance reporting;
- row-level retry scheduling.

**Resolution:** migration `005_operations.sql` adds 30+ normalised tables (details in
`DATABASE_SCHEMA.md`) while leaving the JSONB workspace intact for existing UI state.

### 3.3 High — authorisation was UI-only in places

Role-aware navigation existed, but several actions relied on the client hiding a
button. Tenant checks were present on workspace routes only.

**Resolution:** every new route resolves the session and tenant server-side and
applies a role helper (`requireOrganizationRole`) and tenant resolver
(`resolveOrganizationId`). New tables carry `organization_id` and all queries filter
by it. See `ARCHITECTURE.md` §5.

### 3.4 High — "calling" was a simulation, not an integration

The existing call flow was a browser animation. There was no telephony adapter, no
call-attempt persistence path from a provider, no webhook, and no honest indication
that no call was placed.

**Resolution:** provider adapters were introduced with **mock** implementations for
development. A mock call returns `status: 'simulated'` and never dials. Live Exotel /
Meta / Sarvam activation stays gated behind credentials and is documented as pending.
No code path reports a fabricated live success.

### 3.5 High — no working-hours, retry or assignment policy

Counsellors could act at any time; there was no concept of a shift, break, holiday,
maximum attempt count or fair assignment.

**Resolution:**

- `counsellor_work_schedules` + `counsellor_schedule_exceptions` +
  `organization_settings`.
- A Fastify `onRequest` gate evaluates the counsellor's effective schedule.
- Retry policy is a pure function (`services/retry.ts`) driven by
  `max_call_attempts` and `retry_intervals_minutes`.
- Manual and workload-aware automatic assignment are both supported.

### 3.6 Medium — no consent model

A single `consent: boolean` existed on demo leads. Outbound WhatsApp/calls need
per-channel consent history with an audit trail.

**Resolution:** `communication_consents` stores an append-only decision history;
`services/consent.ts` gates message sending and call creation. A student-level
`consent` summary column is maintained for list views.

### 3.7 Medium — performance reporting was illustrative

Charts were computed from browser workspace arrays, so numbers depended on what the
browser had loaded, not what the organisation actually did.

**Resolution:** `services/metrics.ts` aggregates from persisted call attempts,
interactions, appointments, follow-ups and admissions. Leaderboard scoring uses a
configurable, smoothed formula so small samples cannot dominate. Hourly reports are
generated idempotently by the scheduler.

### 3.8 Medium — front-end monolith

`App.tsx` contains all pages, modals and demo logic. Editing it for every change is
risky.

**Resolution:** new screens live in `src/pages/`, shared HTTP and UI primitives are
in `src/apiClient.ts` and `src/pages/common.tsx`, and `App.tsx` only routes to them.
The legacy pages were not rewritten, to avoid regressions in demo mode.

### 3.9 Low — provider status was implicit

There was no way for an operator to see whether WhatsApp/telephony/speech were
configured.

**Resolution:** `GET /v1/integrations/status` and `GET /v1/config/status` report
`provider`, `configured`, `live` and a human-readable `detail` for each provider.

---

## 4. Environment constraints encountered

| Constraint | Impact |
| --- | --- |
| Docker not installed on the audit machine | `npm run migrate` and DB-backed integration tests could not be executed locally. Verified by TypeScript build and unit tests instead. |
| No live provider accounts/credentials | WhatsApp, Exotel, Sarvam, Meta webhook and S3 paths are implemented against adapters but cannot be activated or end-to-end verified here. |
| Node 26 / npm 11 | Works, but the API declares Node >= 22. |
| No frontend test runner | Vitest/jsdom were not present; adding them was deferred rather than introducing untested dependencies. |

A corrupted `node_modules/fastify` install (missing `types/route.d.ts`) produced
cascading TS7006 errors during the upgrade; it was repaired by reinstalling
`fastify@5.12.8`.

---

## 5. Verified baseline behaviour

The following were confirmed working before changes and must remain working:

- email-code registration, login, logout, password reset;
- HTTP-only revocable sessions in Redis;
- organization invitation flow;
- platform-admin provisioning and organization suspension;
- JSONB workspace load/save with tenant checks;
- Razorpay plan listing, subscription creation and signed webhook handling;
- browser demo mode when `VITE_API_BASE_URL` is empty.

---

## 6. Risk register carried into the implementation

| Risk | Mitigation |
| --- | --- |
| Demo mode could be mistaken for live calling | New pages require API mode and display an explicit notice; mock adapters return `simulated`/`queued` and never claim delivery. |
| Scheduler duplication across replicas | Postgres advisory lock (key `918273646`) guards each job tick. |
| Broad `App.tsx` edits regress existing screens | New code is additive; legacy inline API helper kept behaviour-compatible. |
| Schema drift on existing databases | `005` uses `IF NOT EXISTS` for added columns and constraints; down migration provided. |
| No DB available in audit environment | All logic that can be pure was extracted and unit tested. |
