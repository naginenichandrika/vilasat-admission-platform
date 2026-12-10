# Implementation Roadmap

**Status date:** 10 December 2026
**Legend:** ✅ delivered and verified by build/tests in this environment · 🟡 implemented, runtime depends on customer infrastructure/credentials · ⛔ not implemented

"Verified" here means the TypeScript build and unit tests pass. Database-backed and
provider-backed paths are marked 🟡 where they could not be executed because this
audit machine has no Docker/PostgreSQL/Redis and no live provider credentials.

---

## Phase 0 — Baseline and safety ✅

- Initialise git repository inside `admi/`.
- Add `.gitignore` for node_modules, dist, env files.
- Commit baseline (`chore: baseline import of existing Vilasat application`).
- Confirm existing auth, demo mode, API mode, multi-tenancy and billing compile.

## Phase 1 — Database migration correctness ✅

- Rewrite `apps/api/src/migrate.ts`:
  - discovers every `NNN_*.sql` file;
  - records versions in `schema_migrations`;
  - one transaction per file;
  - advisory lock against concurrent deploys;
  - `--down` support with optional `NNN_*.down.sql`.
- Confirm `004_billing_payments.sql` is now discovered and ordered before `005`.
- Add `005_operations.sql` and `005_operations.down.sql`.

## Phase 2 — Configuration and shared server libraries ✅

- Extend `config.ts` with integration env vars, `JOBS_ENABLED`, `JOBS_POLL_SECONDS`,
  `DEFAULT_ORG_TIMEZONE` and `integrationStatus()`.
- Add `lib/clients.ts` (single shared `pg.Pool`, Redis client).
- Add `lib/authz.ts` (session resolution, role helpers, pagination, tenant resolver).
- Add `lib/audit.ts` (`writeAudit`).
- Refresh `.env.example` with every provider placeholder.

## Phase 3 — Operations schema ✅

Migration `005_operations.sql`:

- roles: add `admission_manager`; add `users.languages`.
- `organization_settings` (timezone, working hours, policy, retry, assignment,
  report interval, leaderboard visibility, scoring weights, calling window).
- colleges, college_courses.
- students, student_college_preferences.
- counsellor_work_schedules, counsellor_schedule_exceptions,
  counsellor_activity_logs, counsellor_assignments.
- lead_interactions.
- campaigns, campaign_media, campaign_message_templates, campaign_students.
- whatsapp_message_templates, whatsapp_messages, communication_consents.
- follow_up_tasks, follow_up_history.
- call_transcripts, call_summaries; extend `voice_call_attempts`.
- notifications, hourly_performance_reports, counsellor_performance_snapshots.
- external_integrations, external_lead_sync_logs, automation_rules, audit_logs.
- Backfill `organization_settings` for existing organizations.

## Phase 4 — Pure domain services ✅

All unit-testable, no I/O:

- `services/workingHours.ts` — timezone-aware evaluation, overnight windows,
  previous-day handling for early-morning shifts, holidays/leave/custom hours.
- `services/retry.ts` — attempt limits and interval selection.
- `services/scoring.ts` — smoothed counsellor score.
- `services/consent.ts` — per-channel gating.
- `services/metrics.ts` — aggregation SQL and row typing.
- `services/reports.ts` — hourly snapshot builder.
- `services/assignment.ts` — workload-aware counsellor selection.
- `services/schedule.ts` — settings/schedule resolution and zod inputs.
- `services/accessGate.ts` — maps schedule state to allow / read-only / block.

## Phase 5 — Provider adapters ✅ (mock) / 🟡 (live)

- `adapters/types.ts` — `WhatsAppProvider`, `TelephonyProvider`,
  `SpeechProvider`, `StorageProvider`, shared errors.
- `adapters/whatsapp.ts` — mock + Meta Cloud API implementation.
- `adapters/telephony.ts` — mock + Exotel implementation.
- `adapters/speech.ts` — mock + Sarvam; Sarvam conversation analysis intentionally
  throws `NotImplementedByProviderError`.
- `adapters/storage.ts` — mock + S3-compatible metadata/upload path.
- `adapters/index.ts` — selection from config.

Live activation is **pending customer credentials** and provider account review.

## Phase 6 — API route modules ✅

Registered in `server.ts`:

- `routes/colleges.ts` — college and course CRUD/archive.
- `routes/campaigns.ts` — campaigns, media, templates, student linking, bulk
  WhatsApp queueing.
- `routes/students.ts` — lifecycle, preferences, assignments, interactions, call
  outcomes, consensus, consent, messages, follow-ups, not-interested/reactivate.
- `routes/schedule.ts` — organization settings, team schedules, exceptions,
  `/v1/me/access`, heartbeat, activity.
- `routes/analytics.ts` — overview, leaderboard, me, trends, hourly reports,
  notifications.
- `routes/integrations.ts` — provider status, integration CRUD, Meta/WhatsApp/
  telephony webhooks, outbound call creation and status, Meta simulator.
- `routes/followups.ts` — follow-up queue, retry queue.
- `routes/system.ts` — audit logs, manual job run, config status, webhook self-test.

## Phase 7 — Access enforcement and jobs ✅

- Fastify `onRequest` working-hours gate:
  - skips `/healthz`, `/v1/auth/`, `/v1/webhooks/`, `/v1/me/access`,
    `/v1/me/heartbeat`;
  - policies: `full_access`, `read_only`, `restricted`;
  - fails open on internal errors to avoid locking a tenant out.
- `jobs/scheduler.ts`:
  - materialise missed follow-ups;
  - materialise due retries;
  - process queued WhatsApp messages;
  - generate idempotent hourly reports;
  - guarded by Postgres advisory lock.

## Phase 8 — Front end ✅

- `src/apiClient.ts` single HTTP helper.
- `src/pages/common.tsx` shared UI primitives.
- `StudentsPage`, `CollegesPage`, `PerformancePage`, `SchedulePage`,
  `IntegrationsPage`.
- Nav entries and role visibility; `admission_manager` mapped to Admin.
- Honest "server-backed mode required" state when `VITE_API_BASE_URL` is unset.
- Supporting CSS.

## Phase 9 — Tests ✅ (backend unit) / ⛔ (frontend)

- `workingHours.test.ts`, `retry.test.ts`, `scoring.test.ts`, `consent.test.ts`,
  `adapters.test.ts`.
- 28 tests pass via `node --import tsx --test "src/**/*.test.ts"`.
- Frontend component tests not added (no test runner configured).

## Phase 10 — Documentation ✅

Ten documents produced (this set), including the client requirements tracker.

---

## Remaining work before "fully live"

These are **not** code gaps disguised as done — they need customer inputs:

1. Provision PostgreSQL 16 and Redis 7, run `npm run migrate`, smoke-test endpoints.
2. Supply and verify WhatsApp Cloud API business account, phone number and templates.
3. Supply Exotel account, caller ID and webhook secret; test a real outbound call and
   inbound status callback.
4. Confirm Sarvam speech analysis contract; implement `analyzeConversation` against
   the real API before claiming AI summaries.
5. Configure Meta Lead Ads app, page token and verify token.
6. Provide an S3-compatible bucket for media.
7. Run a load/soak test of the scheduler and advisory lock under multiple replicas.
8. Add a frontend test runner and component tests for the new pages.
9. Decide whether to migrate legacy JSONB workspace data into normalised tables.
10. Penetration test the new routes for cross-tenant access.
