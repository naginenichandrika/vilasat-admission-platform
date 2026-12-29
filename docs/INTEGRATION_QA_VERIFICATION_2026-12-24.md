# Integration QA Verification — 2026-12-24

## Environment and baseline

- Branch: `feat/missing-features-completion` (working tree on top of `8737e75`)
- Scope: all non-live-integration production work for the single-consultancy
  build (1 owner + 50+ counsellors, 7,500 calls/day, 15,000+ minutes/day).
- Data: synthetic QA fixtures, `.test` emails and fake phone numbers only.
  Throwaway smoke records are archived/soft-deleted; benchmark org
  `99999999-0000-4000-8000-000000000099` is removed in `finally`.
- Providers: **no live provider activation or real traffic**. The local API was
  started with mock overrides (`TELEPHONY_PROVIDER=mock`,
  `SPEECH_AI_PROVIDER=mock`, `WHATSAPP_PROVIDER=mock`,
  `OBJECT_STORAGE_PROVIDER=mock`, `CRM_PROVIDER=mock`, `JOBS_ENABLED=false`,
  `EMAIL_NOTIFICATIONS_ENABLED=false`). No live calls, messages, uploads or
  emails were sent.

## Automated verification

### Builds and unit/component tests

| Check | Command | Result |
| --- | --- | --- |
| API TypeScript build | `npm run build` (apps/api) | PASS |
| API tests | `npm test` (apps/api) | **73/73 passed** |
| Web tests | `npm test` (apps/web) | **49/49 passed** (6 files) |
| Web production build | `npm run build` (apps/web) | PASS |

New API tests cover CSV escaping (`lib/csv.test.ts`), email retry queue
(`lib/emailQueue.test.ts`), synthetic-recipient refusal (`lib/mailer.test.ts`),
`/api/performance` query validation/scoping (`lib/performanceQuery.test.ts`),
the organization registration gate (`lib/registrationGate.test.ts`) and
route-level `GET /api/performance` auth/role/campaign behaviour
(`routes/analytics.test.ts`, 7 tests).
New web tests cover hidden subscription/platform navigation, platform-admin
session rejection, registration-status gating in the login view, and API
download helper wiring.

### QA fixtures and tenant isolation

- `npm run fixtures:seed` then `npm run fixtures:verify` against the local API:
  **42/42 passed, 0 failed**.
- Seed state: 2 QA organizations, 6 fixture users, 2 colleges, 2 courses,
  4 students; cross-tenant reads/writes via path/query/header rejected; counsellor
  restrictions enforced; logout invalidates sessions.

### Feature-completion HTTP smoke

- `npx tsx src/qa/verifyFeatureCompletion.ts` (with mock overrides):
  **274/274 passed, 0 failed**.
- Includes (new/updated on this branch):
  - registration gate + `/v1/auth/registration-status`;
  - `/v1/students/export`: filter parity, counsellor scoping, `X-Export-Row-Count`,
    tenant isolation, audit logging;
  - `/v1/reports/export`: admin/manager-only authorization, invalid date and
    reversed range rejection, **single-day inclusive range accepted**, CSV
    header/content, audit logging;
  - `/api/performance`: unauthenticated rejection, validation, owner vs
    counsellor scoping;
  - signed telephony webhook (valid HMAC updates call, captures recording,
    duplicate delivery idempotent, bad signature 401, mock transcription marked
    failed — never faked);
  - truthful mock behaviour for CRM, storage, WhatsApp, transcription and calls.
- Note: `verifyFeatureCompletion.ts` imports API config, which loads
  `apps/api/.env`. Always pass the mock overrides above in the shell when the
  local `.env` has live provider flags set (as the dev `.env` does).

### Scale benchmark (single consultancy)

- `npm run benchmark:scale` (with mock overrides): **14/14 passed**.
- Seeded throwaway org: 1 owner + **52 counsellors**, **1,500 students**,
  **7,500 calls/day** (6,000 connected, 1,500 missed, **18,000 call minutes**),
  7,500 interactions, 3,000 follow-up tasks. Cleanup verified; script refuses
  `NODE_ENV=production`.
- Final merged-run results on local dev hardware (2026-12-24, `BENCHMARK_JSON`
  from the post-merge run):

| Measurement | Result |
| --- | --- |
| Seed time | 2.35 s |
| Direct `getPerformanceDashboard` (5 runs) | min 148.0ms, avg 159.8ms, p95 181.0ms |
| Direct `getOrganizationMetrics` (3 runs) | min 22.2ms, avg 23.3ms, p95 24.1ms |
| HTTP owner `GET /api/performance` (5 runs) | min 152.3ms, avg 172.0ms, **p95 192.1ms** |
| HTTP counsellor `GET /api/performance` | 29.5ms, rows=1, pinned to own id |
| 10 concurrent owner `/api/performance` requests | wall 566.9ms, **p95 564.0ms**, max 564.0ms |
| `GET /v1/reports/export` (52 rows + TOTAL) | p95 35.5ms, 6,848 bytes, 53 CSV lines |
| `GET /v1/students/export` (1,500 rows) | p95 47.0ms, 424,773 bytes, 1,500 lines |
| `GET /v1/students?limit=100` | 14.6ms |
| `GET /v1/reports/leaderboard` (52 rows) | 15.9ms |
| `GET /v1/reports/overview` | 27.1ms; totals 7,500 calls / 18,000 minutes match DB truth |

- The database-level index benchmark from the integrated branch is recorded
  separately in `docs/PERFORMANCE_BENCHMARK_2026-12-24.md` (225,000 synthetic
  `voice_call_attempts` rows in isolated database `vilasat_benchmark`, 50
  counsellors, 5 campaigns, 30 days; index-only scan cut one-counsellor query
  time from ~21ms to ~4.5ms). The SQL script is `scripts/benchmark-performance.sql`
  and refuses to run outside `vilasat_benchmark`.

## What was verified functionally (non-integration)

- Single-organization registration gate: `ALLOW_ORG_REGISTRATION` = `bootstrap`
  (first org only) / `false` (closed) / `true` (open), enforced on register and
  verify under an advisory lock, surfaced by `/v1/auth/registration-status`; web
  login hides registration when disabled (demo mode still allows local preview).
- Operational email layer: Gmail transport shared with transactional mail;
  in-process queue with 3 attempts/exponential backoff; no-op when disabled,
  unconfigured, or recipient is synthetic/reserved; wired into daily-report,
  reassignment and approval notifications.
- CSV exports: server-side, role/tenant scoped, filtered, formula-safe, audited,
  row-count headers, dated filenames; single-day report ranges inclusive.
- Frontend cleanup: subscription/plans page/nav/CSS removed; no `/v1/billing/usage`
  request; platform-admin nav/routes/pages hidden and `platform_admin` sessions
  rejected in the organization workspace. Backend billing/platform routes remain.
- `/api/performance` validation and scoping extracted to `lib/performanceQuery.ts`
  and exercised by unit tests + authenticated smoke + benchmark.
- Sarvam adapter fixed to `saaras:v3` STT / `bulbul:v3` TTS with base64 audio
  decoding (unit/mock verified only); student status filter fixed.

## Preflight script verification

`scripts/check-integration-env.ps1` was exercised:

- Against a synthetic fixture env file: reports every group `READY` except S3
  (`BLOCKED` because presigning is unimplemented) and exits 0 without `-Strict`,
  non-zero with `-Strict`; never prints values.
- Against the local dev `.env`: prints only key names, flags duplicate keys
  (`GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_FROM_NAME`) and S3 as `BLOCKED`
  when selected; no secret values were output.
- Verified `-AsJson` output and exit codes. This is a structural check only.

## Live integrations — NOT verified (blocked / pending owner)

| Integration | Status | Blocking item / known gap |
| --- | --- | --- |
| Gmail transactional email | Not live-verified | Owner to supply/confirm Gmail credentials and an owner-controlled real inbox; clean duplicate Gmail keys. No real email sent. |
| Operational notification email | Not live-verified | Same Gmail dependency; only unit-tested queue/no-op rules. |
| Exotel telephony | Not live-verified | Credentials structurally present only. `initiateCall` `From`/`To`/`CallerId` must be validated against the actual account; `terminateCall` throws `NotImplementedByProviderError`; status callbacks require `x-vilasat-webhook-signature` HMAC (needs relay or Exotel-compatible setup). |
| Sarvam STT/TTS | Not live-verified | Key not exercised against live API. `analyzeConversation` intentionally throws `NotImplementedByProviderError`; call summaries stay deterministic. |
| WhatsApp Cloud API | Not live-verified | Mock only; needs Meta token, phone number ID, verify token, `META_APP_SECRET`, approved templates, webhook and owner-approved recipient. |
| Meta Lead Ads | Not live-verified | Webhook unconfigured; needs `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_ACCESS_TOKEN`, Page subscription; simulator/mock paths only. |
| S3 object storage | **BLOCKED in code** | `createUploadTarget` throws; requires `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` presigning implementation, then bucket/IAM/CORS setup. |
| CRM webhook | Not live-verified | Mock only; optional endpoint + auth + payload mapping confirmation required. |
| Razorpay | Optional / not configured | Frontend billing UI removed; backend routes exist; credentials absent. |

Credential names, owner steps, webhook URLs and the per-provider activation
checklist are documented in `docs/CREDENTIAL_HANDOVER.md` (values intentionally
omitted). Do not treat a `READY` preflight result as live verification.

## Known limitations

- Release verification via `scripts/verify-release.ps1 -WithQaFixtures` passed
  locally (API tsc/tests/build, web tests/build, fixtures 42/42) on 2026-12-24.
- CI workflow covers API tests/build, migrations, fixture verification and web
  tests/build; the feature smoke and benchmark remain manual pre-release checks.
- No browser E2E suite and no penetration test yet.
- GitHub Actions run and PR review/merge for this branch are not yet verified.
- Scheduler advisory-lock multi-replica behaviour is not load-tested.

## Notes

- Results above are from command outputs observed during this local session.
- Synthetic data only; no live calls, messages, uploads or emails were triggered.
- Do not report blocked/pending items as passed.
