# Testing Guide

## 1. Current automated coverage

| Area | Type | Command | Status |
| --- | --- | --- | --- |
| Working-hours evaluation | Unit | `npm test` (api) | ✅ passing |
| Retry policy | Unit | `npm test` (api) | ✅ passing |
| Leaderboard scoring | Unit | `npm test` (api) | ✅ passing |
| Consent gating | Unit | `npm test` (api) | ✅ passing |
| Provider adapters (mock + error paths) | Unit | `npm test` (api) | ✅ passing |
| API TypeScript build | Compile | `npm run build` (api) | ✅ passing |
| Web TypeScript + Vite build | Compile | `npm run build` (web) | ✅ passing |
| DB-backed integration tests | Integration | `npm run fixtures:verify` (api) | ✅ local fixture suite (42 checks) |
| Frontend unit/component tests | Component | `npm test` (web) | ✅ passing (22 tests) |

**Last verified result:** 41 API tests + 22 web tests pass; both builds succeed.
See `docs/QA_FIXTURES.md` and `docs/FRONTEND_VERIFICATION_2026-12-22.md`.

---

## 2. Run the backend tests

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
npm test
```

The script is:

```
node --import tsx --test "src/**/*.test.ts"
```

Tests are written so they **do not require** a live database or Redis. Adapter tests
set dummy `DATABASE_URL`/`REDIS_URL` before dynamic imports so config parsing
succeeds without connecting.

### What the tests assert

- **`services/workingHours.test.ts`**
  - inside/outside hours, weekends;
  - break windows;
  - holidays, leave, custom hours;
  - overnight windows spanning midnight;
  - early-morning hours belonging to the previous day's shift;
  - timezone-local evaluation (not server time).
- **`services/retry.test.ts`**
  - attempt limits;
  - interval selection for each attempt;
  - exhausted attempts produce an unresolved state.
- **`services/scoring.test.ts`**
  - weights applied correctly;
  - smoothing prevents tiny samples from dominating;
  - ordering by score.
- **`services/consent.test.ts`**
  - missing consent blocks;
  - explicit opt-out blocks;
  - opt-in allows;
  - per-channel isolation.
- **`adapters/adapters.test.ts`**
  - mock WhatsApp returns a mock id and never claims delivery;
  - mock telephony returns `simulated`;
  - disabled providers raise `IntegrationUnavailableError`;
  - Sarvam analysis raises `NotImplementedByProviderError`.

---

## 3. Build verification

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
npx tsc -p tsconfig.json --noEmit
npm run build

cd C:\Users\sarav\Downloads\admi\admi\apps\web
npm run build
```

The API uses strict TypeScript, NodeNext modules and `noEmitOnError`, so a clean
build is a meaningful gate. The web build runs `tsc` then Vite.

---

## 4. Manual API smoke test (requires DB + Redis)

> These were **not** executed on the audit machine (no Docker). Run them in an
> environment with PostgreSQL and Redis before accepting a release.

1. Start stack: `docker compose -f apps/docker-compose.yml up -d`.
2. `cd apps/api; npm run migrate` — confirm `schema_migrations` contains
   `001`–`005`.
3. `npm run dev`; `GET /healthz` returns ok.
4. Register → verify → login; confirm session cookie set.
5. As owner, `GET /v1/settings` returns defaults; `PATCH /v1/settings` updates.
6. Create a college; create a course; create a campaign.
7. Create a student; add a college preference; confirm campaign association.
8. Record a call outcome; confirm:
   - interaction row;
   - `students.call_status`/`status` updated;
   - retry scheduled or unresolved at the limit;
   - follow-up task created.
9. Record consent opt-out for WhatsApp; attempt a message; confirm it is
   `suppressed` and no adapter call is made.
10. `GET /v1/reports/overview` reflects the recorded activity.
11. `POST /v1/jobs/run`; confirm no duplicate hourly report is created twice.
12. Log in as a counsellor outside the schedule; confirm writes are blocked and
    `/v1/me/access` explains why.
13. As admin, `GET /v1/audit-logs` shows the mutations.

### Cross-tenant security checks

- As org A user, request `/v1/students/:id` for an org B student → 404/403.
- Manually set `?organizationId=<other>` → 403.
- As platform admin without `organizationId` → 400.
- Unsigned Meta/telephony webhook → 401.
- Counsellor calling admin endpoints → 403.

---

## 5. Provider testing

| Provider | Without credentials | With credentials |
| --- | --- | --- |
| WhatsApp | Mock records `queued`, never delivers | Send to internal number; verify `sent → delivered → read` |
| Telephony | Mock returns `simulated` | Place one internal call; verify persisted attempt and callback |
| Speech | Mock deterministic output | Verify transcribe/TTS; analysis still unavailable |
| Meta Ads | Use `/v1/integrations/meta/simulate` | Verify challenge + signed payload + dedupe |
| Storage | Mock metadata only | Upload and fetch a real object |

Never claim a provider is live based on mock behaviour.

---

## 6. Regression checklist (legacy features)

Because `App.tsx` was edited, verify in both demo and API mode:

- registration, login, logout, password reset;
- organization invitations and acceptance;
- platform organization list and suspend/reactivate;
- workspace load/save;
- Razorpay checkout creation and signed webhook handling;
- existing Leads/Campaigns/Calls/Appointments/Knowledge/Compliance screens;
- plans and usage page.

---

## 7. Known gaps

- No automated database integration suite in CI yet; local authenticated checks
  run through `docs/QA_FIXTURES.md`.
- No browser E2E suite; web tests cover the error boundary, lazy navigation,
  role gating, local demo sign-out, API helpers and demo storage.
- No load test of the scheduler/advisory lock across replicas.
- No penetration test of the new routes yet.

Recommended next: add an authenticated fixtures job to CI and a browser E2E
suite for the main admission workflows.
