# Frontend Verification — 22 December 2026

Independent verification/backfill performed on 22 Dec 2026 while the frontend
lead was on leave. The 21 Dec report's separate-workspace figures (46 tests,
150.21 kB main JS, 72 smoke checks) were not present in `master` and are not
counted here. Only results reproduced from this repository are recorded below.

## Changes

- Page modules are lazy-loaded with `React.lazy` + `Suspense`:
  `StudentsPage`, `CollegesPage`, `CampaignsPage` (+ `CampaignFormModal`),
  `PerformancePage`, `SchedulePage`, `IntegrationsPage`.
- Routed page content is wrapped in a page-level `ErrorBoundary` keyed by
  organization + page, so navigating away clears an error state.
- The app root is wrapped in an `ErrorBoundary` to prevent a blank screen.
- Modals now render above college/student drawers (`modal-backdrop` z-index
  80; toasts 90), fixing Edit/Delete dialogs being hidden behind the College
  Details drawer.
- Added tests for the error boundary, lazy navigation/direct deep links, role
  navigation restriction, local demo sign-out and shared page helpers.

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Web tests | `npm test` (apps/web) | **4 files, 22 tests passed** (8 existing + 14 new) |
| Web build | `npm run build` (apps/web) | Passed (TypeScript + Vite) |
| API tests | `npm test` (apps/api) | **41 tests passed** |
| API build | `npm run build` (apps/api) | Passed |

No test requires a live API or database. App tests mock `apiClient` so they
always exercise local demo mode regardless of a developer's `.env`.

## Bundle size

Baseline on `c23faef` before these changes: **676.86 kB** main JS
(gzip 169.69 kB) with Vite's `>500 kB` chunk warning.

After lazy loading on this branch: **303.15 kB** main JS (gzip 88.41 kB), no
chunk-size warning. Main JS is ~55% smaller; the page chunks are fetched only
when the page is opened:

| Chunk | Size | Gzip |
| --- | --- | --- |
| `StudentsPage` | 138.42 kB | 29.75 kB |
| `CollegesPage` | 61.67 kB | 14.07 kB |
| `PerformancePage` | 36.34 kB | 9.28 kB |
| `studentsLocalStore` | 34.84 kB | 9.83 kB |
| `CampaignsPage` | 30.20 kB | 6.97 kB |
| `collegesLocalStore` | 28.88 kB | 6.90 kB |
| `IntegrationsPage` | 26.50 kB | 7.54 kB |
| `SchedulePage` | 19.82 kB | 5.16 kB |
| CSS (`index-*.css`) | 99.34 kB | 18.31 kB |

## Browser smoke checks (local, Chromium)

- **Local demo mode:** navigating to Students, Campaigns, Performance, Working
  hours and Integrations loaded each page on demand with **0 console errors**;
  a full reload of `/#/students` rendered the Students page.
- **API mode** (after signing in as QA fixture owner
  `qa.owner.alpha@vilasat.test`; see `docs/QA_FIXTURES.md`):
  - Colleges listed the seeded `QA Alpha Institute of Technology` (HTTP 200;
    previously this endpoint returned 500 due to `count(co.c.id)` — fixed in
    `c23faef`).
  - Students listed both seeded Alpha students from `/v1/students` (HTTP 200).
  - Campaigns rendered its empty state for the new organization.
  - No application console errors after sign-in.

Provider integrations remain mock/disabled (`live: false`); no live calling,
WhatsApp, speech or storage activation was tested or claimed.
