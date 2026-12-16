# Team Assignment Messages

Copy-paste messages for assigning the week of **14–18 December 2026**.
Full task detail lives in `docs/TEAM_WORK_PLAN.md`; the messages below point each
person to the right sections so the assignment stays short.

> Do **not** send provider API keys, `.env` files, production database passwords, or
> customer data in these messages. Live credentials are added by the owner after
> Friday.

---

## 1. Before you send anything — checklist

Share these with all three members:

- [ ] Repository access (GitHub/GitLab invite, or a zip of the `admi` folder).
- [ ] The `docs/` folder, especially:
      - `TEAM_WORK_PLAN.md` (their daily tasks)
      - `ENVIRONMENT_SETUP.md` (how to run the app)
      - `ARCHITECTURE.md` (how the system fits together)
      - `API_DOCUMENTATION.md` (endpoints)
      - `TESTING_GUIDE.md` (what to test)
- [ ] The branch names and merge order.
- [ ] The week dates and Friday demo time.
- [ ] The communication channel (Teams/Slack/WhatsApp group) and daily 18:00 report.
- [ ] Who to ask for help: Jayapradha for backend, Chandrika for UI, Hemalatha for
      tests/integrations.
- [ ] Confirmation that **no real credentials are needed this week**.

Do **not** share:

- `.env` files or any secret.
- Production database URL.
- Real customer phone numbers or student data.
- Provider API keys/tokens.
- Billing/Razorpay secret keys.

---

## 2. Common kickoff message (send to all three)

```text
Hi team,

We are starting the one-week hardening sprint for the Vilasat Admission Assistant
platform: Monday 14 Dec to Friday 18 Dec 2026.

Goal: prove the new operations platform works on a real database, fix what is
broken, add tests and CI, and leave a release candidate that is ready for live
provider credentials.

Please read these first (in this order):
1. docs/TEAM_WORK_PLAN.md  — your daily tasks and acceptance criteria
2. docs/ENVIRONMENT_SETUP.md — how to run API and web locally
3. docs/ARCHITECTURE.md — system overview
4. docs/API_DOCUMENTATION.md — endpoints
5. docs/TESTING_GUIDE.md — what needs testing

Important rules:
- No real provider credentials are needed this week. Use mocks and the Meta
  simulator. Never commit .env or any secret.
- Work only in your own files/folders (listed in your assignment message).
- Create your branch, commit daily, and push by 18:00.
- Daily 18:00 report: Done / Next / Blockers.
- If you are blocked for more than 30 minutes, ask in the group instead of sitting
  on it.
- Friday 16:00 is the joint demo and handover.

Branches:
- team/jayapradha-backend
- team/chandrika-frontend
- team/hemalatha-qa

Merge order Friday: Jayapradha -> Hemalatha -> Chandrika.

Reply with:
1. "Received" and any access issue.
2. Your Monday first task.
3. Any blocker you already see.

Thanks,
[Your name]
```

---

## 3. Message to Jayapradha — Backend & Database Lead

```text
Hi Jayapradha,

You are the Backend & Database Lead for the 14–18 Dec sprint.

Your goal: prove the database and API work end-to-end on real PostgreSQL, fix every
defect found, and leave a verified release candidate.

Your branch: team/jayapradha-backend

Read first:
- docs/TEAM_WORK_PLAN.md -> section 1 "Jayapradha — Backend & Database"
- docs/ENVIRONMENT_SETUP.md
- docs/DATABASE_SCHEMA.md
- docs/API_DOCUMENTATION.md
- docs/TESTING_GUIDE.md section 4

Your week:
- Mon: Start PostgreSQL + Redis, run `npm run migrate`, confirm 001–006 applied,
  check /healthz, start docs/RELEASE_VERIFICATION.md.
- Tue: Full student lifecycle smoke test; fix API bugs.
- Wed: Role/tenant security, working-hours gate, scheduler idempotency; wire the
  webhook signature helper from Hemalatha.
- Thu: Reporting accuracy and legacy auth/billing regression.
- Fri: Clean-database migration proof, final build/tests, merge.

You own:
apps/api/src/lib, apps/api/src/routes, apps/api/src/services,
apps/api/src/jobs, apps/api/src/server.ts, apps/api/src/migrate.ts,
apps/api/migrations, apps/api/.env.example

Please do not edit apps/web or existing frontend files.

Daily 18:00 report: Done / Next / Blockers, and push your branch.
Friday deliverable: green build/tests, clean-DB migration proof, completed
docs/RELEASE_VERIFICATION.md, backend PR merged.

No real provider credentials this week. Use mocks. Never commit .env or secrets.

Reply with "Received", your Monday first task, and any access/DB blocker.
```

---

## 4. Message to Chandrika — Frontend Lead

```text
Hi Chandrika,

You are the Frontend Lead for the 14–18 Dec sprint.

Your goal: make every new screen usable against the real API, handle loading/empty/
error states honestly, add frontend tests, and finish responsive/accessibility
polish.

Your branch: team/chandrika-frontend

Read first:
- docs/TEAM_WORK_PLAN.md -> section 2 "Chandrika — Frontend"
- docs/ENVIRONMENT_SETUP.md
- docs/API_DOCUMENTATION.md
- docs/ARCHITECTURE.md section 4

Your week:
- Mon: Students list + profile against the API; fix field/state bugs.
- Tue: Colleges, courses and campaign creation flow.
- Wed: Performance and Working hours pages.
- Thu: Integrations page, responsive widths (1366/1024/768/390), accessibility.
- Fri: Add Vitest + React Testing Library tests, final build, merge, demo path.

You own:
apps/web (all pages, styles, package.json for frontend test tooling)

Please do not edit apps/api, migrations or backend tests.

Daily 18:00 report: Done / Next / Blockers, and push your branch.
Friday deliverable: frontend tests passing, production build passing, screenshots or
a short recording of the demo path, frontend PR merged.

No real provider credentials this week. Use the API with mock providers. Never commit
.env or secrets.

Reply with "Received", your Monday first task, and any access blocker.
```

---

## 5. Message to Hemalatha — Integrations & QA Lead

```text
Hi Hemalatha,

You are the Integrations & QA Lead for the 14–18 Dec sprint.

Your goal: prove the adapter layer never fakes success, add automated tests and CI,
and leave a credential handover checklist for the owner.

Your branch: team/hemalatha-qa

Read first:
- docs/TEAM_WORK_PLAN.md -> section 3 "Hemalatha — Integrations & QA"
- docs/INTEGRATION_GUIDE.md
- docs/TESTING_GUIDE.md
- docs/ARCHITECTURE.md section 7

Your week:
- Mon: Harden adapter tests: mock WhatsApp/telephony/speech/storage never claim a
  real delivery or call.
- Tue: Create apps/api/src/lib/webhooks.ts + tests; write
  scripts/verify-release.ps1; tell Jayapradha the helper is ready.
- Wed: Add .github/workflows/ci.yml; verify /v1/integrations/status for
  mock/disabled/misconfigured providers.
- Thu: End-to-end mock scenarios and security probes; build a repeatable smoke
  script.
- Fri: Final QA on merged master; write docs/CREDENTIAL_HANDOVER.md; merge.

You own:
apps/api/src/adapters, new apps/api/src/lib/webhooks.ts,
new *.test.ts files, .github/workflows, scripts,
docs/CREDENTIAL_HANDOVER.md

Please do not edit route logic without pairing with Jayapradha, and do not edit
apps/web.

Daily 18:00 report: Done / Next / Blockers, and push your branch.
Friday deliverable: CI green, QA evidence recorded, credential handover doc complete
with no secrets, QA branch merged.

No real provider credentials this week. Use mocks and the Meta simulator. Never
commit .env, real phone numbers or provider keys.

Reply with "Received", your Monday first task, and any access blocker.
```

---

## 6. Short version (WhatsApp / Teams)

```text
Sprint 14–18 Dec: Vilasat operations platform hardening.

Jayapradha — backend/DB: migrations on real PostgreSQL, API smoke tests, security,
working hours, scheduler, reporting. Branch: team/jayapradha-backend.

Chandrika — frontend: fix Students/Colleges/Performance/Schedule/Integrations pages,
responsive + accessibility, Vitest tests. Branch: team/chandrika-frontend.

Hemalatha — integrations/QA: adapter tests, webhook signature helper, CI, smoke
scripts, credential handover. Branch: team/hemalatha-qa.

Read docs/TEAM_WORK_PLAN.md for daily tasks. No real credentials this week — use
mocks. Never commit .env. Daily 18:00: Done/Next/Blockers. Friday 16:00 demo.
```

---

## 7. What to expect back on day one

Each member should reply with:

1. **"Received"** and confirmation they can access the repo.
2. **Their Monday first task** in their own words.
3. **Any blocker** — missing Docker, no PostgreSQL, no Node, etc.

If someone cannot run the stack on Monday morning, Jayapradha should help them first;
the rest of the week depends on a working local environment.

---

## 8. What to hold back until after Friday

- WhatsApp Cloud API token, phone number id, template approval.
- Exotel key, secret, account SID, caller ID, webhook secret.
- Sarvam API key.
- Meta app id/secret, verify token, page token.
- S3 bucket and keys.
- Production database/Redis URLs.
- Razorpay live keys.

Share these only after Hemalatha's `docs/CREDENTIAL_HANDOVER.md` is complete and the
team has signed off the mock-based release candidate.
