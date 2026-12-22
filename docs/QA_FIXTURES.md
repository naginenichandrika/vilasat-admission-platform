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
