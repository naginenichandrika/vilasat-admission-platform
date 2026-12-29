# API Documentation

Base URL (local): `http://localhost:8080`
All operational endpoints require an HTTP-only session cookie obtained from
`POST /v1/auth/login`. Requests must be sent with credentials
(`credentials: 'include'`). JSON in, JSON out.

**Error shape:** `{ "error": "message" }` with 400/401/403/404/409/5xx.

**Roles:** `owner`, `admin`, `admission_manager`, `counselor`, `platform_admin`.
`ADMIN_ROLES` = owner/admin/admission_manager/platform_admin.
`CONFIG_ROLES` = owner/admin/admission_manager/platform_admin.
Counsellors can read their own assigned students and report their own outcomes;
admins have organization-wide access. Platform admins must pass
`?organizationId=` (or `x-organization-id`) to target a tenant. The web app no
longer exposes platform-admin screens or accepts platform-admin sessions in the
organization workspace; platform routes remain for backend compatibility.

**API modes:** the UI still supports local demo mode for previews; API mode uses
these endpoints. Live integrations stay `mock` until separately verified (see
`INTEGRATION_GUIDE.md` and `CREDENTIAL_HANDOVER.md`).

**Pagination:** `?limit=` (1–200, default 50) and `?offset=`.

---

## 1. Health and config

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/healthz` | none | Liveness; checks DB + Redis. |
| GET | `/v1/auth/registration-status` | none | `{ enabled }`: whether public organization registration is currently open (see `ALLOW_ORG_REGISTRATION`). |
| GET | `/v1/plans` | none | Legacy plan prices (backend-only; plans UI removed). |
| GET | `/v1/config/status` | admin | Non-secret runtime config flags (jobs, integrations). |
| GET | `/v1/integrations/status` | session | Adapter provider/configured/live/detail for WhatsApp, telephony, speech, Meta Ads, storage, CRM. |

---

## 2. Authentication (legacy, unchanged)

| Method | Path | Body / notes |
| --- | --- | --- |
| POST | `/v1/auth/register` | `{ organizationName, kind, city, fullName, email, password }` → emails code; rejected (403) when public registration is closed by `ALLOW_ORG_REGISTRATION` (`bootstrap` allows only while no organization exists; `false` closes; `true` opens). |
| POST | `/v1/auth/verify-registration` | `{ email, code }` → creates org + owner; same registration gate under an advisory lock. |
| POST | `/v1/auth/forgot-password` | `{ email }` |
| POST | `/v1/auth/reset-password` | `{ email, code, password }` |
| POST | `/v1/auth/login` | `{ email, password }` → sets session cookie |
| GET | `/v1/auth/me` | Current session |
| POST | `/v1/auth/logout` | Revokes session |
| POST | `/v1/auth/accept-invitation` | `{ token, password, fullName? }` |

## 3. Team and platform (legacy)

| Method | Path | Role |
| --- | --- | --- |
| GET | `/v1/team` | owner/admin |
| POST | `/v1/organizations/:organizationId/invitations` | owner/admin |
| PATCH | `/v1/team/:memberId` | owner/admin |
| GET | `/v1/platform/organizations` | platform_admin |
| PATCH | `/v1/platform/organizations/:organizationId/status` | platform_admin |
| GET | `/v1/platform/analytics` | platform_admin |
| GET | `/v1/platform/payments` | platform_admin |

## 4. Workspace, billing, webhooks (legacy)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/v1/workspaces/:organizationId` | Tenant checkout of JSONB workspace |
| PUT | `/v1/workspaces/:organizationId` | Tenant save |
| POST | `/v1/billing/subscription` | `{ planId }` → Razorpay subscription |
| GET | `/v1/billing/usage` | Minutes/usage and overage |
| POST | `/v1/webhooks/razorpay` | HMAC-verified, idempotent |

---

## 5. Students

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/assignable-counsellors` | session | Counsellors with active lead counts |
| GET | `/v1/students` | session | `?q=&status=&limit=&offset=`; counsellors see own |
| GET | `/v1/students/export` | session | Server-side CSV export mirroring student list filters (`q`, `status`, `counselorId`, `collegeId`, `course`, `city`, `ids` up to 500; `limit` ignored). Counsellors are pinned to their own assigned students. Caps at 50,000 rows; sets `X-Export-Row-Count` and writes audit `students.exported`. |
| POST | `/v1/students/bulk-assign` | admin | `{ studentIds, counsellorId, reason? }` |
| POST | `/v1/students` | admin | Create student; optional consent, assignment, college preference |
| GET | `/v1/students/:studentId` | session | Full profile bundle (preferences, assignment, interactions, follow-ups, summaries, messages, campaigns) |
| PATCH | `/v1/students/:studentId` | session | Update editable fields |
| DELETE | `/v1/students/:studentId` | admin | Soft delete (`deleted_at`) |
| POST | `/v1/students/:studentId/college-preferences` | session | Add/update preference; links active campaigns |
| DELETE | `/v1/students/:studentId/college-preferences/:preferenceId` | session | Withdraw |
| POST | `/v1/students/:studentId/assignments` | config | Assign counsellor (enforces one active) |
| GET | `/v1/students/:studentId/assignments` | session | Assignment history |
| POST | `/v1/students/:studentId/interactions` | session | Log call/WhatsApp/note/meeting |
| POST | `/v1/students/:studentId/call-outcome` | session | Outcome, notes, transcript, follow-up, rejection reason, preference; applies retry policy |
| POST | `/v1/students/:studentId/reactivate` | config | Clear rejection, reset retry |
| POST | `/v1/students/:studentId/not-interested` | session | Reason + notes |
| GET | `/v1/students/:studentId/summaries` | session | Call summaries |
| POST | `/v1/students/:studentId/summaries` | session | Create manual/deterministic summary |
| POST | `/v1/students/:studentId/consent` | session | `{ channel, status, source?, notes? }` → append-only decision |
| GET | `/v1/students/:studentId/messages` | session | WhatsApp history |
| POST | `/v1/students/:studentId/messages` | session | `{ body, templateId? }`; consent-gated, queued |
| POST | `/v1/students/:studentId/follow-ups` | session | `{ kind, dueAt, notes? }` |
| GET | `/v1/students/:studentId/follow-ups` | session | Follow-ups |

**Call outcome request (example):**

```json
{
  "outcome": "Interested",
  "notes": "Asked about hostel fees",
  "followUpInHours": 24,
  "collegePreferences": [{ "collegeId": "uuid", "interestLevel": "high" }]
}
```

Response includes `retry: { done, reason, nextAttemptAt? }`.

**Consent:** outbound calls and WhatsApp are refused when the matching
`communication_consents` decision is `opted_out`, regardless of UI state.

---

## 6. Colleges and courses

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/colleges` | session | `?q=&status=active|archived|all` |
| POST | `/v1/colleges` | config | Create (name, shortName, urls, address, city, state, contacts, description, status) |
| GET | `/v1/colleges/:collegeId` | session | Detail + courses + campaigns |
| PATCH | `/v1/colleges/:collegeId` | config | Update |
| DELETE | `/v1/colleges/:collegeId` | config | Archive |
| POST | `/v1/colleges/:collegeId/courses` | config | Create course (fees in paise) |
| PATCH | `/v1/colleges/:collegeId/courses/:courseId` | config | Update |
| DELETE | `/v1/colleges/:collegeId/courses/:courseId` | config | Archive |

---

## 7. Campaigns

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/campaigns` | config | `?collegeId=&status=` |
| POST | `/v1/campaigns` | config | Create |
| GET | `/v1/campaigns/:campaignId` | config | Detail |
| PATCH | `/v1/campaigns/:campaignId` | config | Update |
| DELETE | `/v1/campaigns/:campaignId` | config | Archive |
| POST | `/v1/campaigns/:campaignId/media` | config | Attach media metadata |
| POST | `/v1/campaigns/:campaignId/templates` | config | Message template |
| POST | `/v1/campaigns/:campaignId/students` | config | Link students |
| GET | `/v1/campaigns/:campaignId/students` | config | Linked students |
| POST | `/v1/campaigns/:campaignId/messages/bulk` | config | Queue WhatsApp to many students (consent-aware) |
| GET | `/v1/campaigns/:campaignId/messages` | config | Message log |

---

## 8. Working hours and access

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/settings` | config | Organization settings |
| PATCH | `/v1/settings` | config | Update settings (partial) |
| GET | `/v1/me/access` | session | Current allow/deny, reason, policy, local time, schedule |
| POST | `/v1/me/heartbeat` | session | Activity heartbeat |
| GET | `/v1/team/schedules` | config | All counsellor schedules |
| GET | `/v1/team/:userId/schedule` | config | One schedule |
| PUT | `/v1/team/:userId/schedule` | config | Set schedule (future-dated version) |
| GET | `/v1/team/:userId/schedule-exceptions` | admin | List exceptions |
| POST | `/v1/team/:userId/schedule-exceptions` | config | Add holiday/leave/custom hours |
| GET | `/v1/team/:userId/activity` | admin | Activity log |

`GET /v1/me/access` response:

```json
{
  "allowed": false,
  "reason": "outside_hours",
  "policy": "read_only",
  "localDate": "2026-12-10",
  "localTime": "21:14",
  "schedule": { "source": "counsellor", "startTime": "09:00", "endTime": "17:00" }
}
```

---

## 9. Performance and notifications

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/reports/overview` | admin | `?from=&to=` totals + per-counsellor |
| GET | `/v1/reports/export` | admin/manager | CSV of counsellor performance; `?from=&to=` inclusive UTC dates (default last 7 days), `format=csv` only. Sets `X-Export-Row-Count` (counsellor rows) and writes audit `reports.exported`; includes a `TOTAL` row. |
| GET | `/api/performance` | session | Counsellor performance dashboard (`startDate`, `endDate`, optional `counsellorId`/filters); counsellors are scoped to their own metrics. Invalid date ranges/params return 400. |
| GET | `/v1/reports/leaderboard` | session | Ranked, smoothed score (visibility setting respected) |
| GET | `/v1/reports/me` | session | Own metrics |
| GET | `/v1/reports/trends` | admin | Daily call/interest series |
| GET | `/v1/reports/hourly` | admin | `?limit=` recent hourly reports |
| POST | `/v1/reports/hourly/run` | admin | Force generation (idempotent) |
| GET | `/v1/notifications` | session | `?limit=` + unread count |
| PATCH | `/v1/notifications/:notificationId/read` | session | Mark one read |
| POST | `/v1/notifications/read-all` | session | Mark all read |

`from`/`to` accept ISO dates or timestamps.

---

## 10. Follow-ups and retries

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/follow-ups` | session | `?status=&from=&to=`; counsellors see own |
| PATCH | `/v1/follow-ups/:followUpId` | session | `{ status: completed|cancelled|pending, notes? }` |
| GET | `/v1/retries/due` | admin | Students due for retry now |

---

## 11. Integrations and webhooks

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/v1/integrations` | config | Organization integration records |
| POST | `/v1/integrations` | config | Create `{ provider, name, config, status }` (no secrets) |
| PATCH | `/v1/integrations/:integrationId` | config | Update status/config |
| POST | `/v1/integrations/meta/simulate` | config | Development-only Meta lead import path |
| POST | `/v1/integrations/webhook-test` | admin | Self-test webhook signature path |
| GET | `/v1/webhooks/meta` | none | Meta verify challenge (`hub.mode`, `hub.verify_token`, `hub.challenge`) |
| POST | `/v1/webhooks/meta` | signature | Meta Lead Ads payload; HMAC-SHA256 `x-hub-signature-256` |
| GET | `/v1/webhooks/whatsapp` | none | WhatsApp verify challenge |
| POST | `/v1/webhooks/whatsapp` | signature | WhatsApp delivery status; HMAC via `META_APP_SECRET` |
| POST | `/v1/webhooks/telephony` | signature | Call status; HMAC-SHA256 raw body in `x-vilasat-webhook-signature: sha256=<hex>` using `TELEPHONY_WEBHOOK_SECRET` |
| POST | `/v1/calls` | session | Create outbound call via adapter (consent + working hours) |
| GET | `/v1/calls/:providerCallId/status` | session | Provider call status |

Webhook handlers reject unsigned requests (401) or return 503 when the secret is
not configured; they never process an unverified payload. Meta/WhatsApp POSTs
verify `x-hub-signature-256` with `META_APP_SECRET`.

### CSV exports

- Responses are `text/csv; charset=utf-8` attachments with `Cache-Control: no-store`.
- CSV cells starting with `=`, `@`, tab or carriage return are prefixed with a
  single quote to neutralise common spreadsheet formula triggers; `+91...`-style
  phone numbers are preserved unchanged.
- Row-count headers (`X-Export-Row-Count`) and audit log entries are written for
  both exports.

---

## 12. Operations and audit

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| GET | `/v1/audit-logs` | admin | `?entityType=&entityId=&limit=&offset=` |
| POST | `/v1/jobs/run` | admin | Run one scheduler tick manually |

---

## 13. Status codes

| Code | Meaning |
| --- | --- |
| 200 / 201 | Success |
| 400 | Validation error or missing organization context |
| 401 | No/expired session, or failed webhook signature |
| 403 | Role or tenant violation, or blocked by working-hours policy |
| 404 | Not found within the caller's tenant |
| 409 | Conflict (duplicate, already exists) |
| 503 | Required provider/secret not configured |
