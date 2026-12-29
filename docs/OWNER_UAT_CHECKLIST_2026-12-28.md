# Owner UAT Checklist — 28 December 2026

## Purpose and safety

Use only the QA fixture organizations, synthetic student records, reserved `.test` email addresses and test phone numbers. Run against a non-production environment with mock integrations. Do not enable billing, payment collection, live email, WhatsApp, telephony, speech or CRM delivery for this checklist.

Record the environment, tester role, result, timestamp and sanitized evidence. Do not include passwords, tokens, cookies, personal data or secret values.

## Owner

- [x] Sign in with QA Alpha Owner and confirm the QA Alpha organization.
- [x] Open the Team page; verify the organization team and active QA Alpha counsellor are visible.
- [x] Open Students; verify both assigned and unassigned QA Alpha students are visible (2 total).
- [x] Export student CSV; verify 2 records, 15 columns and only QA Alpha student data.
- [x] Verify export response: HTTP 200, `X-Export-Row-Count: 2`, dated filename and `Cache-Control: no-store`.
- [ ] Verify Students page loading, search/filter behavior and API error/retry states.
- [x] Open Performance with a valid date range; verify the dashboard loads.
- [x] Download and inspect the Owner Performance CSV; verify 13 columns and Alpha-only records. Confirm the `reports.exported` audit entry through the audit API.
- [x] Verify owner audit-log access; route filters records by the signed-in owner's organization.
- [x] Verify registration status: HTTP 200, `enabled: false` in QA environment.
- [ ] Confirm subscription/Plans & usage navigation and billing UI are hidden.
- [ ] Check the workspace at desktop and narrow/mobile viewport widths.

## Admission manager

- [x] Sign in as QA Beta Manager and confirm the organization is Vilasat QA Beta Consultancy.
- [x] Open the dashboard; verify the server-backed workspace loads.
- [x] Open Students; verify both Beta students are visible (2 total: 1 assigned and 1 unassigned).
- [x] Export student CSV; verify 2 records, 15 columns and only Beta student data.
- [x] Verify export response status: HTTP 200.
- [x] Verify `X-Export-Row-Count: 2`.
- [x] Verify dated filename: `vilasat-students-2026-12-28.csv`.
- [x] Verify `Cache-Control: no-store`.
- [x] Open Compliance; verify the page and Consent audit section load.
- [x] Confirm visible manager navigation includes Analytics, Performance, Working hours, Integrations, Settings and Team.
- [ ] Open Performance and export a report successfully.
- [ ] Verify audit-log access and organization-scoped entries through the API.
- [ ] Attempt an organization mismatch; confirm access is denied.
- [ ] Complete remaining manager-only UI and action checks.
- [ ] Obtain formal manager UAT sign-off.

## Counsellor

- [x] Sign in as QA Alpha Counsellor and confirm the counsellor workspace.
- [x] Open Students; verify only the assigned QA Alpha student is visible (1 total; the unassigned student is not shown).
- [x] Export students; verify the CSV contains only the assigned student (1 record, 15 columns).
- [x] Verify the counsellor export contains QA Alpha data only.
- [x] Open Performance; verify the Personal Scope view loads.
- [x] Verify Performance displays only the signed-in QA Alpha Counsellor's row.
- [x] Attempt cross-organization student export; HTTP 403, no Beta data returned.
- [x] Attempt report export and audit-log access; both returned HTTP 403.
- [ ] Check loading, empty and API-error states.
- [ ] Obtain formal counsellor UAT sign-off.

## Security and data checks

- [x] Automated tests cover missing-session 401 responses for protected routes.
- [x] Automated tests cover unauthorized counsellor 403 responses for protected audit-log and report-export routes.
- [x] Automated tests cover student export role and organization scoping.
- [x] Automated tests cover Performance authentication, date validation, campaign filtering and counsellor scoping.
- [x] Automated tests cover audit-log organization scoping, entity filtering and pagination.
- [x] Automated tests cover registration gate bootstrap, enabled and disabled states.
- [x] Automated tests cover audit record creation and database failure handling.
- [x] Owner student CSV export verified with 2 records and expected response headers.
- [x] Counsellor student CSV export verified with 1 assigned record.
- [x] Manager student CSV export verified with 2 Beta records and expected response headers.
- [x] Database audit records confirmed separately by organization: QA Alpha — 77; QA Beta — 2.
- [x] Complete manual unauthenticated audit-log check; HTTP 401.
- [ ] Complete manual invalid-filter browser check.
- [x] Complete manual cross-organization student export check; HTTP 403.
- [ ] Verify successful export audit entries with the expected organization and actor in the database.
- [x] Complete manual registration gate verification; HTTP 200, `enabled: false`.

## Automated verification results

- API tests: 91 passed, 0 failed.
- Frontend tests: 49 passed, 0 failed.
- API TypeScript check: passed.
- API production build: passed.
- Frontend production build: passed.
- QA fixture verification: 42/42 passed.
- Feature completion smoke: 265/265 passed.
- Synthetic scale benchmark: previously recorded as 14/14 passed.
- `git diff --check`: passed in the previously recorded verification.
- Feature smoke note: signed recording-capture webhook test was skipped because `TELEPHONY_WEBHOOK_SECRET` was not configured.
- Full PowerShell release script: not verified end-to-end because of the Windows/WSL Node dependency mismatch. Equivalent API, frontend and fixture checks were run manually in Ubuntu.

## Audit-log implementation note

The backend provides `GET /v1/audit-logs`, with organization scoping and role restrictions. Automated tests cover missing sessions, counsellor denial, owner access, admission manager access, organization scoping, entity filtering and pagination.

The visible frontend navigation does not currently contain a dedicated Audit Logs page. Database verification found 77 audit records for Vilasat QA Alpha College and 2 for Vilasat QA Beta Consultancy. Browser-based audit-log UI verification remains pending.

## Sign-off

- Owner UAT: **Partial** — login, dashboard, Team page, student visibility and student CSV export verified; remaining Owner checklist items pending.
- Manager UAT: **Partial** — login, dashboard, organization-specific student visibility, CSV export and response headers verified; remaining checks and formal sign-off pending.
- Counsellor UAT: **Partial** — login, dashboard, assigned-student visibility, student CSV export and Performance personal scope verified; remaining checks and formal sign-off pending.
- Security regression tests: **Automated coverage passed** — manual mismatch and error-state checks remain pending.
- Live provider and payment checks: Not part of this UAT; require separate owner approval, approved test targets and a scheduled integration window.
- PR #8: Keep OPEN; team-lead review and approval are pending. Do not merge without authorization.

## Additional browser UAT evidence — 28 December 2026

- QA Alpha Owner Performance dashboard loaded with the selected date range.
- Owner Performance CSV downloaded and inspected: 13 columns, Alpha-only counsellor rows and correct totals.
- Owner audit API returned a `reports.exported` entry attributed to QA Alpha Owner.
- Registration status endpoint `/v1/auth/registration-status`: HTTP 200, `enabled: false`.
- QA Alpha Counsellor report export: HTTP 403.
- QA Alpha Counsellor audit-log access: HTTP 403.
- Unauthenticated audit-log request: HTTP 401.
- QA Alpha Counsellor attempt to export QA Beta organization data: HTTP 403; response denied access to that organization.
- Mobile viewport set to 390 × 844; page content was visible, but clipping and horizontal-scroll behavior were not conclusively verified.
- React console showed a duplicate-key warning on the Performance page; no code change made during UAT.
