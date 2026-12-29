# Testing Guide

## 1. Current automated coverage

| Area | Type | Command | Status |
| --- | --- | --- | --- |
| Working-hours evaluation | Unit | `npm test` (api) | ✅ passing |
| Retry policy | Unit | `npm test` (api) | ✅ passing |
| Leaderboard scoring | Unit | `npm test` (api) | ✅ passing |
| Consent gating | Unit | `npm test` (api) | ✅ passing |
| Provider adapters (mock + error paths) | Unit | `npm test` (api) | ✅ passing |
| CSV escaping, email queue/mailer, performance query, registration gate | Unit | `npm test` (api) | ✅ passing |
| Student/report export security, CSV response headers and tenant scoping | Route tests | `npm test` (api) | ✅ passing |
| Audit-log role/tenant filtering and audit write behavior | Route/unit tests | `npm test` (api) | ✅ passing |
| API TypeScript build | Compile | `npm run build` (api) | ✅ passing |
| Web TypeScript + Vite build | Compile | `npm run build` (web) | ✅ passing |
| DB-backed integration tests | Integration | `npm run fixtures:verify` (api) | ✅ local fixture suite (42 checks) |
| Feature completion smoke | HTTP smoke | `npx tsx src/qa/verifyFeatureCompletion.ts` (api) | ✅ 274/274 checks (local API + DB, mock overrides) |
| Scale benchmark (single consultancy) | HTTP + service | `npm run benchmark:scale` (api) | ✅ 14/14 checks (local API + DB, mock overrides) |
| Frontend unit/component tests | Component | `npm test` (web) | ✅ passing (49 tests, 6 files) |

**Local verification (2026-12-28):** 91 API tests + 49 web tests pass;
API TypeScript check and API/web production builds pass. Earlier fixture and
smoke results: `fixtures:verify` 42/42, feature-completion smoke 274/274,
scale benchmark 14/14 (2026-12-24). See `docs/QA_FIXTURES.md`,
`docs/INTEGRATION_QA_VERIFICATION_2026-12-24.md`,
`docs/FEATURE_COMPLETION_VERIFICATION_2026-12-23.md` and
`docs/FRONTEND_VERIFICATION_2026-12-22.md`.

`scripts/verify-release.ps1` runs the offline gates (API tsc/tests/build, web
tests/build). Add `-WithQaFixtures` for fixture seed/verification, or
`-WithFullQa` for fixtures, feature-completion smoke and synthetic scale
benchmark against a running local API with mock providers. It does not run live providers.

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
- **`lib/csv.test.ts`**: CSV quoting/escaping, preserves `+91...` phones,
  neutralises leading `=`, `@`, tab, CR, CRLF line endings.
- **`lib/emailQueue.test.ts`**: retry/backoff, max attempts, failure reporting
  without throwing.
- **`lib/mailer.test.ts`**: synthetic/reserved domains (`.test`, `.example`,
  `.invalid`, `localhost`, `example.com`) always refused; real routable
  addresses allowed.
- **`lib/performanceQuery.test.ts`**: `/api/performance` date validation and
  counsellor scoping rules.
- **`lib/registrationGate.test.ts`**: `bootstrap` / `false` / `true` behavior
  for `/v1/auth/register` and `/v1/auth/verify-registration`.
- **`routes/exports.test.ts`**: student/report export authentication, role access,
  tenant and counsellor scoping, invalid filters, CSV response headers and audit entries.
- **`routes/system.test.ts`**: audit-log authentication, admin-role access,
  organization scoping, entity filtering and pagination.
- **`lib/audit.test.ts`**: audit insert fields, JSON serialization and best-effort DB errors.
- **`routes/analytics.test.ts`**: `GET /api/performance` returns 401 without a
  session, 200 for owner/manager, scopes counsellor queries to the signed-in
  counsellor, passes campaign filters through and rejects invalid/reversed
  dates with 400.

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

## 4. DB-backed checks (require PostgreSQL + Redis + running API)

Use **mock overrides** for the API process whenever you run the QA smoke or
benchmark, even if `.env` has live provider flags set. Never run these scripts
with live telephony/speech/WhatsApp/email enabled, and never target real
student/owner phone numbers or inboxes.

```powershell
cd C:\Users\sarav\Downloads\admi\admi\apps\api
$env:TELEPHONY_PROVIDER='mock'; $env:SPEECH_AI_PROVIDER='mock'
$env:WHATSAPP_PROVIDER='mock'; $env:OBJECT_STORAGE_PROVIDER='mock'
$env:CRM_PROVIDER='mock'; $env:JOBS_ENABLED='false'
$env:EMAIL_NOTIFICATIONS_ENABLED='false'
node --env-file=.env dist/server.js   # in a separate terminal
```

Then:

```powershell
# Fresh QA fixture state and tenant/role verification
npm run fixtures:seed
npm run fixtures:verify                # 42 checks

# Feature-completion HTTP smoke (throwaway records cleaned up)
npx tsx src/qa/verifyFeatureCompletion.ts   # 274 checks

# Single-consultancy scale benchmark (52 counsellors, 7,500 calls, 18,000 min)
# Seeds throwaway org 99999999-...-0099, measures, then removes it.
npm run benchmark:scale                # 14 checks; prints BENCHMARK_JSON line
```

`benchmark:scale` refuses `NODE_ENV=production`. The smoke intentionally leaves
behind reusable QA WhatsApp templates and import jobs in the Alpha fixture org
(see `docs/QA_FIXTURES.md`); re-run `fixtures:seed` afterwards if you want a
clean fixture baseline, then `fixtures:verify`.

If `TELEPHONY_WEBHOOK_SECRET` is set on both the API and the smoke process, the
smoke also exercises signed recording capture and bad-signature rejection (see
`verifyFeatureCompletion.ts` header comment).

### Cross-tenant security checks (also covered by smoke/fixtures)

- As org A user, request `/v1/students/:id` for an org B student → 404/403.
- Manually set `?organizationId=<other>` → 403.
- As platform admin without `organizationId` → 400.
- Unsigned/bad-signature Meta/telephony webhook → 401; missing secret → 503.
- Counsellor calling admin endpoints → 403.
- Counsellor `/v1/students/export` contains only assigned students.

---

## 5. Provider testing

Real credentials and per-provider live checklists are in
`docs/CREDENTIAL_HANDOVER.md`. Run
`powershell -File scripts\check-integration-env.ps1` to check credential
presence/format without printing values.

| Provider | Without credentials (mock) | With live credentials (owner-approved test targets) |
| --- | --- | --- |
| Gmail | Transactional send errors; operational notifications no-op | Real registration/reset/invite email + one operational notification; synthetic `.test` recipients still refused |
| WhatsApp | Mock records messages, never delivers | Send approved template to internal number; verify `sent → delivered → read`; check STOP opt-out |
| Telephony (Exotel) | Mock returns `simulated` | Place one internal call; verify persisted attempt and signed callback. Known gaps: request mapping to validate, `terminateCall` unimplemented |
| Speech (Sarvam) | Mock transcription marked failed; no invented transcript | Verify STT/TTS (`saaras:v3`/`bulbul:v3`); analysis still unavailable/unimplemented |
| Meta Ads | Use `/v1/integrations/meta/simulate` (non-prod only) | Verify challenge + signed payload + real lead fetch (`META_PAGE_ACCESS_TOKEN`) + dedupe |
| Storage (S3) | Mock metadata only | **Blocked in code**: presigning SDK not implemented; keep mock |
| CRM | Mock completes jobs locally (`mock: true`) | Optional: verify webhook receives payload and returns 2xx |

Never claim a provider is live based on mock behaviour.

---

## 6. Regression checklist

Because `App.tsx` and key pages were edited, verify in both demo and API mode:

- registration, login, logout, password reset (registration hidden when
  `/v1/auth/registration-status` reports disabled; API enforces the gate);
- organization invitations and acceptance;
- workspace load/save;
- existing Leads/Campaigns/Calls/Appointments/Knowledge/Compliance screens;
- `/api/performance` dashboard for owner/manager/counsellor scoping;
- Students list filters + "Export CSV"/"Export Selected" in API mode;
- Performance "Export CSV" for admins/managers;
- platform-admin nav/routes/pages are absent and a `platform_admin` session is
  rejected in the organization workspace;
- no "Plans & usage"/subscription page or nav entry; no frontend call to
  `/v1/billing/usage`.

### Provider and security manual checks

- Unsigned Meta/WhatsApp/telephony webhook → 401; missing secret → 503.
- Out-of-hours counsellor writes blocked; `/v1/me/access` explains why.
- Exports write audit logs (`students.exported`, `reports.exported`).
- CSV download headers include `X-Export-Row-Count` and dated filename.

---

## 7. Known gaps

- CI runs API tests/build, migrations, fixture seed/verify, feature-completion
  smoke, synthetic scale benchmark, and web tests/build
  (`.github/workflows/ci.yml`). The local feature smoke and scale benchmark
  were also run manually on 2026-12-28 with mock providers.
- No browser E2E suite; web tests cover the error boundary, lazy navigation,
  role gating, local demo sign-out, hidden platform/subscription UI,
  registration gating, API helpers and demo storage.
- No load test of the scheduler/advisory lock across replicas.
- No penetration test of the new routes yet.
- Live integration verification is blocked on owner credentials/test targets;
  see `docs/CREDENTIAL_HANDOVER.md` and
  `docs/INTEGRATION_QA_VERIFICATION_2026-12-24.md`.
- S3 storage and Exotel call termination remain code gaps.

Recommended next: browser E2E for main admission workflows, then live
provider verification one provider at a time with owner-approved targets.


## Synthetic scale benchmark results — 2026-12-28

- Result: 14/14 checks passed with mock providers.
- Dataset: 52 counsellors, 1,500 students, 7,500 call attempts and 18,000 call minutes.
- Owner performance API p95: 176.76 ms (under the 2-second target).
- Ten concurrent performance requests: 372.23 ms total (under the 5-second target).
- Report CSV export: 38.36 ms; student CSV export (1,500 rows): 171.70 ms.
- Owner/counsellor scoping, CSV totals, row counts, dated filename, student list,
  leaderboard and reports overview checks passed.
- This is synthetic mock-environment evidence, not production-load or live-provider certification.
