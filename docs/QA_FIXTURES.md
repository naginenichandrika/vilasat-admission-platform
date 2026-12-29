# QA Fixtures and Tenant-Isolation Checks

Local/development-only test data for verifying multi-tenancy and role
restrictions. **Never run these fixtures against production or staging with
real data.**

## Seed

With PostgreSQL running and migrations applied:

```powershell
cd apps/api
npm run fixtures:seed
```

The seed is idempotent: it replaces only the fixture organizations identified
by fixed UUIDs and leaves all other organizations untouched.

| Organization | Role | Email |
| --- | --- | --- |
| Vilasat QA Alpha College | owner | `qa.owner.alpha@vilasat.test` |
| Vilasat QA Alpha College | admission_manager | `qa.manager.alpha@vilasat.test` |
| Vilasat QA Alpha College | counselor | `qa.counsellor.alpha@vilasat.test` |
| Vilasat QA Beta Consultancy | owner | `qa.owner.beta@vilasat.test` |
| Vilasat QA Beta Consultancy | admission_manager | `qa.manager.beta@vilasat.test` |
| Vilasat QA Beta Consultancy | counselor | `qa.counsellor.beta@vilasat.test` |

- Shared local password: set `QA_FIXTURE_PASSWORD` (8–128 characters) or use the
  dev-only default printed by `fixtures:seed` (`VilasatQa!2026`). Do not reuse
  that password for any real account.
- Emails use the reserved `.test` domain; phone numbers are synthetic.
- Each organization has one college, one course, one assigned student and one
  unassigned student, plus settings on the default `09:00–17:00` workday.
- The script refuses to run when `NODE_ENV=production`.

## Verify

Start the API (`npm run dev`), then:

```powershell
cd apps/api
npm run fixtures:verify
```

`fixtures:verify` logs in through the real HTTP API and exits non-zero on any
failure. It covers:

- organization owners can only list or read their own students, colleges,
  settings and workspaces;
- cross-tenant reads/writes via path, query string or `x-organization-id`
  header are blocked;
- cross-tenant college preferences are rejected;
- counselors only see assigned students, and cannot create colleges, change
  settings, read audit logs or manage the team;
- `admission_manager` can update configuration and read reports, but cannot
  access platform-admin endpoints;
- logout invalidates the session.

The default test suite (`npm test`) stays database-free; run `fixtures:verify`
as an authenticated QA check whenever the API or authz rules change.

## Verified 2026-12-22

- `fixtures:seed`: 2 organizations, 6 users, 2 colleges, 2 courses, 4 students.
- `fixtures:verify`: **42/42 passed**.
- Scratch-database check: migrations `001`–`006` applied, re-apply was a no-op,
  `006` and `005` rolled back cleanly, `005`–`006` re-applied, scratch DB
  dropped afterwards.
- Found and fixed `GET /v1/colleges` returning HTTP 500 because the count used
  `co.c.id` instead of `co.id`.

## Verified 2026-12-23 (feature completion branch)

- Migration `007_feature_completion` applied; full `007` down/up cycle verified
  on the local scratch database, then all 7 migrations applied.
- `fixtures:seed` and `fixtures:verify`: **42/42 passed** after reset.
- Feature completion API smoke (`src/qa/verifyFeatureCompletion.ts`):
  **245/245 passed** against the local API on port 8080. The smoke archives its
  throwaway records and restores fixture settings.
- The smoke intentionally leaves behind reusable QA WhatsApp templates
  (`QA Interested Follow-up` approved, `QA Draft Follow-up` draft) and import
  jobs in the Alpha organization; these are expected and not fixture pollution
  of students/colleges.
- Signed telephony-webhook smoke variant passed on a temporary API port with
  `TELEPHONY_WEBHOOK_SECRET` set and `JOBS_ENABLED=false`.

## Verified 2026-12-24 (non-integration completion)

All runs used local synthetic data with the API forced to mock overrides
(`TELEPHONY_PROVIDER`, `SPEECH_AI_PROVIDER`, `WHATSAPP_PROVIDER`,
`OBJECT_STORAGE_PROVIDER`, `CRM_PROVIDER` = `mock`; `JOBS_ENABLED=false`;
`EMAIL_NOTIFICATIONS_ENABLED=false`).

- Migrations `001`–`007` applied on the local database.
- `fixtures:seed` + `fixtures:verify`: **42/42 passed**.
- Feature-completion smoke (`src/qa/verifyFeatureCompletion.ts`): **274/274
  passed, 0 failed**, including registration gate/status, `/v1/students/export`
  filters/scoping/tenant isolation, `/v1/reports/export` admin/manager role
  checks and inclusive single-day ranges, and `/api/performance` auth,
  validation and counsellor scoping.
- Scale benchmark (`src/qa/benchmarkScale.ts`, `npm run benchmark:scale`):
  **14/14 passed**. Seeds throwaway org `99999999-0000-4000-8000-000000000099`
  with 1 owner + 52 counsellors, 1,500 students, 7,500 calls (6,000 connected,
  1,500 missed, 18,000 call minutes), 7,500 interactions, 3,000 follow-up tasks,
  then removes the org in `finally`. Measured on local dev hardware:
  - seed time ~2.4s; owner `GET /api/performance` p95 ~192ms (5 runs, avg ~172ms);
  - counsellor `GET /api/performance` ~30ms, pinned to their own metrics;
  - 10 concurrent owner performance requests: wall ~567ms, p95 ~564ms, max ~564ms;
  - reports CSV export (52 counsellors + TOTAL): p95 ~36ms (~6.8KB);
  - students CSV export (1,500 rows): p95 ~47ms (~425KB), `X-Export-Row-Count=1500`;
  - overview ~27ms, student list ~15ms, leaderboard (52 rows) ~16ms.
  - Exact figures are printed in the benchmark's `BENCHMARK_JSON` line.
- API unit tests: **73/73 passed**; web tests: **49/49 passed**; API and web
  production builds passed.
- Smoke run leaves the usual QA templates/import jobs in the Alpha fixture org;
  re-seed before a fresh `fixtures:verify` if needed.
- No live provider calls, messages, uploads or emails were made.
