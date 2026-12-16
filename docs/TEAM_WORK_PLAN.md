# Team Work Plan — Week of 14–18 December 2026

**Project:** Vilasat Admission Assistant — operations platform upgrade
**Team:** Jayapradha · Chandrika · Hemalatha
**Working days:** Monday 14 Dec → Friday 18 Dec 2026
**Prepared:** 11 December 2026

> **Credentials rule:** nobody on the team needs real provider keys this week.
> All integration work uses the built-in mocks and the Meta simulator. The owner
> (you) will add live WhatsApp / Exotel / Sarvam / Meta / S3 credentials **after**
> the tasks below are completed and verified. Never commit `.env` or any secret.

---

## 0. How the week is organised

### Ownership (avoid git conflicts)

| Member | Role | Owns these paths | Must not edit |
| --- | --- | --- | --- |
| **Jayapradha** | Backend & database lead | `apps/api/src/lib/**`, `apps/api/src/routes/**`, `apps/api/src/services/**`, `apps/api/src/jobs/**`, `apps/api/src/server.ts`, `apps/api/src/migrate.ts`, `apps/api/migrations/**`, `apps/api/.env.example` | `apps/web/**` |
| **Chandrika** | Frontend lead | `apps/web/**` (all pages, styles, package.json for test tooling) | `apps/api/**` |
| **Hemalatha** | Integrations & QA lead | `apps/api/src/adapters/**`, new files in `apps/api/src/lib/webhooks.ts`, new `*.test.ts` files, `.github/workflows/**`, `scripts/**`, `docs/CREDENTIAL_HANDOVER.md` | existing route logic (pair with Jayapradha), `apps/web/**` |

If a fix crosses an ownership line, the owner of the file makes the change after a
5-minute pairing call. Do not both edit the same file on the same day.

### Branches

```powershell
git checkout master
git pull
git checkout -b team/jayapradha-backend
git checkout -b team/chandrika-frontend
git checkout -b team/hemalatha-qa
```

Merge order on Friday: **Jayapradha → Hemalatha → Chandrika**. One teammate reviews
each PR. Never merge with a red build.

### Daily rhythm

| Time | Activity |
| --- | --- |
| 09:30 | 15-minute stand-up: yesterday, today, blockers |
| 13:00 | Midday check-in only if blocked |
| 18:00 | Post Done / Next / Blockers in the team chat; push branch |
| Friday 16:00 | Joint demo + handover |

### Shared staging environment

Jayapradha brings up PostgreSQL + Redis on Monday morning. Everyone uses the same
local API (`http://localhost:8080`) and web app (`http://localhost:5173`).
No one edits another member's `.env`.

```powershell
cd apps
docker compose up -d
```

If Docker is unavailable, install PostgreSQL 16 and Redis 7 locally and use the
connection strings from `apps/api/.env.example`.

---

## 1. Jayapradha — Backend & Database

**Goal for the week:** prove the database and API actually work end-to-end on a real
PostgreSQL instance, fix every defect found, and leave a verified release candidate.

### Monday 14 Dec — Database and migration proof

**Morning**

- [ ] Create `apps/api/.env` from `.env.example`. Set only `DATABASE_URL`,
      `REDIS_URL`, `APP_ORIGIN`, `EMAIL_CODE_SECRET` (32+ chars), `COOKIE_SECURE=false`.
- [ ] Start PostgreSQL and Redis (`docker compose up -d` from `apps/`).
- [ ] Run `npm install` and `npm run migrate` in `apps/api`.
- [ ] Verify applied migrations:
      `SELECT version FROM schema_migrations ORDER BY version;` → must show
      `001`, `002`, `003`, `004`, `005`, `006`.
- [ ] Verify `billing_payments`, `students`, `organization_settings` tables exist.
- [ ] Start the API (`npm run dev`) and check `GET /healthz`.

**Afternoon**

- [ ] Re-run `npm run migrate` and confirm it is idempotent (no duplicate errors).
- [ ] Test `npm run migrate -- --down 006_workday_end.sql` and
      `005_operations.sql` on a **scratch** database, then re-apply. Do not do this on the only database with data.
- [ ] Fix any migration/SQL error found and commit.
- [ ] Write results into `docs/RELEASE_VERIFICATION.md` (new file): environment,
      commands, output summary, failures.

**Deliverable / acceptance**

- Clean database has 001–006 applied.
- `/healthz` returns 200.
- `docs/RELEASE_VERIFICATION.md` contains the exact commands and results.
- No secret is committed.

### Tuesday 15 Dec — API smoke test and fixes

**Morning**

- [ ] Walk the manual checklist in `docs/TESTING_GUIDE.md` §4:
      register → verify → login → `GET /v1/settings` → create college → create
      course → create campaign → create student → add preference.
- [ ] Record each request/response result in `docs/RELEASE_VERIFICATION.md`.

**Afternoon**

- [ ] Exercise the student lifecycle:
      call outcome → follow-up → consent → WhatsApp queue → not interested →
      reactivate → soft delete.
- [ ] Confirm:
      - call outcome updates `students.status`, `call_status`, retry;
      - opt-out creates a `communication_consents` row and suppresses messages;
      - soft-deleted students disappear from `GET /v1/students`;
      - duplicate phone returns 409.
- [ ] Fix defects in `routes/students.ts` and related services.
- [ ] Add or update API tests for any bug fixed (coordinate with Hemalatha so you
      do not both edit the same test file).

**Deliverable / acceptance**

- Full student lifecycle works on real PostgreSQL.
- Each bug has a fix commit and a test or a documented manual proof.
- `docs/RELEASE_VERIFICATION.md` updated with pass/fail.

### Wednesday 16 Dec — Security, working hours, scheduler

**Morning**

- [ ] Role matrix test: owner/admin/admission_manager/counsellor/platform_admin
      against colleges, settings, schedule, students, reports, integrations.
- [ ] Cross-tenant test: with an org A session, request an org B student/college id
      → must be 404/403, never data.
- [ ] `?organizationId=<other>` → 403; platform admin without `organizationId` → 400.
- [ ] Counsellor outside working hours:
      - `GET /v1/me/access` explains the state;
      - writes return 403 under `read_only`/`restricted`;
      - reads still work under `read_only`;
      - admins are exempt.
- [ ] Webhook rejection: unsigned Meta/telephony request → 401.

**Afternoon**

- [ ] Scheduler verification:
      - `POST /v1/jobs/run` twice; exactly one hourly report per interval;
      - overdue follow-up becomes `missed`;
      - due retry is materialised;
      - queued WhatsApp message is processed once.
- [ ] Confirm the advisory lock prevents double processing when the job is triggered
      concurrently (two manual calls in quick succession).
- [ ] Fix any authorisation, gate or scheduler bug found.
- [ ] Wire the shared `verifyHmacSignature` helper from Hemalatha into
      `routes/integrations.ts` (her Monday/Tuesday deliverable).

**Deliverable / acceptance**

- Security checklist passes.
- Working-hours gate behaves per policy.
- Scheduler is idempotent.
- No cross-tenant leak.

### Thursday 17 Dec — Reporting accuracy and legacy regression

**Morning**

- [ ] Seed enough activity to make reporting meaningful (students, outcomes,
      follow-ups, appointments).
- [ ] Verify `/v1/reports/overview`, `/leaderboard`, `/me`, `/trends`,
      `/hourly` match the seeded records.
- [ ] Verify scoring smoothing: a counsellor with 1–2 calls does not outrank
      consistent activity.
- [ ] Verify leaderboard visibility (`admins` vs `all`) for a counsellor.

**Afternoon**

- [ ] Regression-test legacy features:
      registration, login/logout, invitation, workspace load/save, Razorpay plan
      listing, platform organization list, suspend/reactivate.
- [ ] Confirm `admission_manager` sees the operational Admin pages and is not
      blocked by `CONFIG_ROLES`.
- [ ] Fix defects; update `docs/RELEASE_VERIFICATION.md`.
- [ ] Push branch and open PR; request review from Hemalatha.

**Deliverable / acceptance**

- Reporting numbers reconcile with seeded data.
- Legacy flows still work.
- PR open with green `tsc` and tests.

### Friday 18 Dec — Stabilise, document, demo

**Morning**

- [ ] Fresh-database test: drop and recreate the DB, run `npm run migrate`, start
      API, run the smoke path once more. This proves a new deployment works.
- [ ] Run `npm run build` and `npm test` in `apps/api`; both green.
- [ ] Finalise `docs/RELEASE_VERIFICATION.md` with:
      - environment and versions;
      - commands run;
      - pass/fail table;
      - known limitations (no live provider test yet).
- [ ] Merge backend PR after review.

**Afternoon**

- [ ] Demo the backend flows with Chandrika (15 minutes).
- [ ] Hand over to Hemalatha for final QA.
- [ ] List anything blocked on real credentials in the handover doc.

**Deliverable / acceptance**

- Clean-install migration works.
- Build + tests green.
- Verification doc complete.
- Backend merged to `master`.

**If finished early:** add a `npm run seed:demo` script that creates one organization,
three colleges, ten students and some outcomes for demos. Document it in
`docs/ENVIRONMENT_SETUP.md`.

---

## 2. Chandrika — Frontend

**Goal for the week:** make every new screen usable with the real API, handle empty /
loading / error states honestly, add frontend tests, and leave a clean responsive UI.

### Monday 14 Dec — Students screen

**Morning**

- [ ] Start the web app with `VITE_API_BASE_URL=http://localhost:8080`.
- [ ] Sign in and click every new nav item: Students, Colleges, Performance,
      Working hours, Integrations.
- [ ] Record every broken screen, wrong field name or console error in a checklist
      (use `docs/RELEASE_VERIFICATION.md` §Frontend or a separate section).
- [ ] Fix `apps/web/src/pages/StudentsPage.tsx` list:
      - search and status filter;
      - loading, empty and error states;
      - refresh;
      - correct `fullName`/`camelCase` handling.

**Afternoon**

- [ ] Fix the student detail dialog:
      - profile, preferences, consent, assignment, follow-ups, messages;
      - call outcome, reject, add preference;
      - WhatsApp queue action;
      - ensure a failed request shows a readable error, never a success toast.
- [ ] Verify the demo-mode notice appears when `VITE_API_BASE_URL` is empty.

**Deliverable / acceptance**

- Students list and profile work against the API.
- No blank screen on empty data or API failure.
- `npm run build` in `apps/web` passes.

### Tuesday 15 Dec — Colleges and campaigns

**Morning**

- [ ] Verify `CollegesPage.tsx`:
      - college list/search/status filter;
      - create college with validation;
      - detail with courses and campaigns.
- [ ] Fix field label/spacing/error issues.

**Afternoon**

- [ ] Verify course creation (fee input in rupees → paise conversion) and archive.
- [ ] Verify campaign creation from a college and that it appears in the detail.
- [ ] Confirm archived colleges/courses disappear from active options but historical
      records remain visible.
- [ ] Check keyboard focus and labels on every form field.

**Deliverable / acceptance**

- Full college → course → campaign flow works.
- Fee values display correctly (₹, no floating-point artifacts).
- `npm run build` passes.

### Wednesday 16 Dec — Performance and Working hours

**Morning**

- [ ] Verify `PerformancePage.tsx`:
      - date range;
      - overview KPIs;
      - leaderboard (and the 403 message for counsellors when visibility is admins);
      - trends, hourly reports, notifications;
      - mark read / mark all read.
- [ ] Fix any incorrect empty state or misleading number.
- [ ] Ensure "server-backed mode required" is shown in demo mode.

**Afternoon**

- [ ] Verify `SchedulePage.tsx`:
      - organization defaults form saves and reloads;
      - working days, break, policy, retry, assignment, weights;
      - team schedule edit;
      - exceptions (holiday/leave/custom hours);
      - `/v1/me/access` notice matches what the API enforces.
- [ ] Confirm form validation prevents empty working days and invalid times.
- [ ] Add inline hints explaining that admins are exempt from the gate.

**Deliverable / acceptance**

- Performance and schedule screens are accurate and usable.
- A counsellor sees only their own data; an admin sees the team.
- `npm run build` passes.

### Thursday 17 Dec — Integrations, responsive and accessibility

**Morning**

- [ ] Verify `IntegrationsPage.tsx`:
      - provider cards show honest `live: false` with mocks;
      - create integration (JSON config validation);
      - status change;
      - webhook endpoint list;
      - Meta simulator — explain that a Meta Ads integration must be created first.
- [ ] Fix any misleading text that implies a mock delivered a message or placed a
      call.

**Afternoon**

- [ ] Responsive pass at 1366px, 1024px, 768px and 390px:
      - tables scroll instead of overflowing;
      - dialogs fit;
      - nav usable.
- [ ] Accessibility pass:
      - every input has a label;
      - dialogs close with Escape;
      - error notices use `role="alert"`;
      - buttons have discernible names.
- [ ] Add the small usability fixes found (no redesign).

**Deliverable / acceptance**

- Integrations screen is accurate and honest.
- No horizontal overflow on the tested widths.
- No inaccessible form controls.

### Friday 18 Dec — Frontend tests, final build, demo

**Morning**

- [ ] Add Vitest + React Testing Library to `apps/web` (dev dependencies only).
- [ ] Add tests for:
      - `pages/common.tsx` (`Badge`, `Dialog` Escape/close, `ApiRequired`);
      - one page with a mocked `fetch` (loading, empty, error, success).
- [ ] Add `npm test` script and document it in `docs/TESTING_GUIDE.md`.
- [ ] Run `npm test` and `npm run build`; both green.

**Afternoon**

- [ ] Final UI walkthrough with Jayapradha.
- [ ] Fix only blocking issues after 15:00; no new features.
- [ ] Merge frontend PR after review.
- [ ] Prepare a 10-minute demo path:
      login → students → record outcome → performance → working hours →
      integrations → demo-mode notice.

**Deliverable / acceptance**

- Frontend tests run in CI/local.
- Production build passes.
- Demo path works without touching the database manually.

**If finished early:** add a "copy phone number" and "open WhatsApp link" convenience
on the student profile, or improve the empty states with direct action links.

---

## 3. Hemalatha — Integrations & QA

**Goal for the week:** prove that the adapter layer never fakes success, add automated
tests and CI, and produce the credential handover checklist for the owner.

### Monday 14 Dec — Adapter contract hardening

**Morning**

- [ ] Read `apps/api/src/adapters/types.ts`, `whatsapp.ts`, `telephony.ts`,
      `speech.ts`, `storage.ts`.
- [ ] Expand `adapters.test.ts` (or add focused files) to prove:
      - mock WhatsApp returns a `mock-wa-*` id and never claims a real delivery;
      - mock telephony returns `status: 'simulated'` and `live: false`;
      - `disabled` providers throw `IntegrationUnavailableError`;
      - Sarvam `analyzeConversation` throws `NotImplementedByProviderError`;
      - storage mock returns `mock: true` and no real URL.
- [ ] Run `npm test`; all new tests pass without a database.

**Afternoon**

- [ ] Add a test that the adapter status cannot report `live: true` for a mock
      provider. If the current code makes this hard to test, note it for Jayapradha
      instead of editing route code.
- [ ] Document the adapter contract in `docs/INTEGRATION_GUIDE.md` if anything is
      missing.

**Deliverable / acceptance**

- New tests fail if a mock starts claiming live delivery.
- `npm test` green.
- No production code change outside `adapters/**` and tests.

### Tuesday 15 Dec — Webhook signature helper and tests

**Morning**

- [ ] Create `apps/api/src/lib/webhooks.ts` with a pure
      `verifyHmacSignature(raw: Buffer, signature: string, secret: string): boolean`
      using `createHmac('sha256')` and `timingSafeEqual`.
- [ ] Add `apps/api/src/lib/webhooks.test.ts`:
      - valid signature accepted;
      - wrong signature rejected;
      - missing/short signature rejected;
      - different secret rejected.
- [ ] Tell Jayapradha the helper is ready; she wires it into
      `routes/integrations.ts` on Wednesday.

**Afternoon**

- [ ] Write `scripts/verify-release.ps1`:
      - runs API `tsc`, tests and build;
      - runs web build;
      - prints a clear pass/fail summary and exits non-zero on failure.
- [ ] Run it once and fix script bugs.

**Deliverable / acceptance**

- Signature helper is tested and ready.
- Release script runs from the repo root.

### Wednesday 16 Dec — CI and integration-status checks

**Morning**

- [ ] Add `.github/workflows/ci.yml`:
      - Node 22;
      - `npm ci` in `apps/api`, `npm test`, `npm run build`;
      - `npm ci` in `apps/web`, `npm run build` (and `npm test` once Chandrika adds it).
- [ ] Ensure the workflow does not need secrets.
- [ ] Push and confirm the workflow result if the repository is on GitHub.

**Afternoon**

- [ ] Test `/v1/integrations/status` in each configuration:
      - `mock` → `configured: true`, `live: false`;
      - `disabled` → `configured: false`, `live: false`;
      - a real provider without credentials → `configured: false`, `live: false`.
- [ ] Record the matrix in `docs/INTEGRATION_GUIDE.md`.
- [ ] Verify the API never returns a fake success when an adapter is unavailable.

**Deliverable / acceptance**

- CI is green on a clean checkout.
- Status matrix is documented and matches behaviour.

### Thursday 17 Dec — End-to-end mock scenarios and security probes

**Morning**

- [ ] With Jayapradha's local API running, test:
      - Meta simulator import and duplicate suppression;
      - WhatsApp queue → scheduler → message status stays honest with the mock;
      - create call via `/v1/calls` → response says `simulated`/`live: false`;
      - unsigned webhook → 401.
- [ ] Turn the checks into repeatable requests in `scripts/smoke-api.ps1`
      (or extend the release script). Use a test user/org you create locally.
- [ ] Do not commit credentials or real phone numbers.

**Afternoon**

- [ ] Security probes:
      - counsellor calling admin endpoints → 403;
      - cross-tenant student id → 404/403;
      - expired/absent session → 401;
      - SQL-injection-looking search strings are handled safely.
- [ ] Report defects to Jayapradha with the exact request, expected and actual.

**Deliverable / acceptance**

- Repeatable smoke script exists.
- All probes pass or have an assigned fix.
- Findings recorded in `docs/RELEASE_VERIFICATION.md`.

### Friday 18 Dec — Final QA and credential handover

**Morning**

- [ ] Run the full release script on the merged `master`.
- [ ] Re-run the manual checklist in `docs/TESTING_GUIDE.md`; record pass/fail.
- [ ] Re-test the top three risk areas: tenant isolation, working hours, mock
      provider honesty.
- [ ] Merge the QA branch after review.

**Afternoon**

- [ ] Write `docs/CREDENTIAL_HANDOVER.md`:
      - every env var per provider (WhatsApp, Exotel, Sarvam, Meta, S3);
      - what each value is and where to get it;
      - which endpoint/webhook URL to register;
      - exact live-test steps the owner will run after adding credentials;
      - a signed "not yet live" checklist.
- [ ] Demo the QA evidence with the team.
- [ ] Hand the document to the owner (you).

**Deliverable / acceptance**

- `master` is green.
- QA evidence is documented.
- Credential handover doc is complete and contains no secrets.

**If finished early:** add a `scripts/check-env.ps1` that validates required/optional
env vars before starting the API.

---

## 4. Dependency timeline

| Day | Jayapradha | Chandrika | Hemalatha |
| --- | --- | --- | --- |
| Mon | DB + migrations + release log | Students page fixed | Adapter tests hardened |
| Tue | Student lifecycle + fixes | Colleges/campaigns fixed | Signature helper + release script |
| Wed | Security + scheduler + wire helper | Performance + schedule fixed | CI + status matrix |
| Thu | Reporting + legacy regression | Integrations + responsive/a11y | Mock E2E + security probes |
| Fri | Clean-DB proof + merge | Frontend tests + merge | Final QA + credential handover |

### Handoffs that must happen

1. **Tue 12:00** — Hemalatha tells Jayapradha `lib/webhooks.ts` is ready.
2. **Wed 10:00** — Jayapradha wires the helper and confirms tests pass.
3. **Thu 16:00** — Jayapradha's API is stable enough for Hemalatha's smoke scripts.
4. **Fri 09:30** — All branches pushed; merge order Jayapradha → Hemalatha → Chandrika.

---

## 5. Definition of Done (applies to every task)

A task is only done when:

- [ ] The change is committed on the member's branch and pushed.
- [ ] `npm run build` passes for the affected app.
- [ ] `npm test` passes for the affected app (or the reason it cannot run is written
      down).
- [ ] The behaviour was checked against the running app, not only by reading code.
- [ ] No secret, real phone number or provider key is committed.
- [ ] The relevant doc is updated (`RELEASE_VERIFICATION.md`,
      `INTEGRATION_GUIDE.md`, `TESTING_GUIDE.md`).
- [ ] Another teammate reviewed the PR.
- [ ] The daily Done/Next/Blockers note is posted.

---

## 6. What the owner (you) does after Friday

The team will stop at the edge of live activation. You then:

1. Add real credentials to the server environment / secret manager — never to git.
2. Follow `docs/CREDENTIAL_HANDOVER.md` step by step.
3. Run the live tests it lists:
   - one WhatsApp message to an internal number;
   - one Exotel call to an internal number;
   - one Sarvam transcription/TTS request;
   - one Meta test lead through the real webhook;
   - one media upload to the real bucket.
4. Confirm `/v1/integrations/status` reports `live: true` only for verified
   providers.
5. Sign the activation checklist and schedule the production migration window.

---

## 7. Friday demo script (10 minutes)

1. Sign in as owner; show the working-hours banner.
2. Create/open a college, add a course, show its campaign.
3. Create a student, add a college preference.
4. Record an interested call outcome; show the follow-up and retry.
5. Opt the student out of WhatsApp; attempt a message; show it is suppressed.
6. Open Performance; show the KPI change, leaderboard and hourly report.
7. Open Integrations; show mocks are `live: false` and the simulator works.
8. Switch to a counsellor account; show own-only data and working-hours block.
9. Switch to demo mode (empty `VITE_API_BASE_URL`); show the honest notice.
10. Close with the handover doc and the remaining credential steps.
