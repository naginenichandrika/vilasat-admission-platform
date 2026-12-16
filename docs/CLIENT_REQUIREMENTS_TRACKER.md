# Client Requirements Tracker

**Project:** Vilasat Admission Assistant — operations platform upgrade
**Last updated:** 10 December 2026

**Status legend**

| Symbol | Meaning |
| --- | --- |
| ✅ | Implemented and verified by build/unit tests in this environment |
| 🟡 | Implemented; runtime depends on customer infrastructure or credentials not available here |
| ⛔ | Not implemented (or intentionally not claimed) |
| 🔵 | Customer input required |

"Verified" means TypeScript build + unit tests pass. It does **not** mean a live
provider call or a database-backed end-to-end run was executed here (no Docker,
PostgreSQL, Redis or provider accounts on the audit machine).

---

## 1. Roles and access

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 1.1 | Roles: owner, admin, admission manager, counsellor, platform admin | ✅ | `users_role_check` includes `admission_manager`; `Session.role` and web type updated; `authz.ts` | — |
| 1.2 | Role-based navigation | ✅ | `App.tsx` navigation; counsellor set; admins get operational pages | — |
| 1.3 | Server-side role enforcement (not UI-only) | ✅ | `requireOrganizationRole` on every new route | — |
| 1.4 | Tenant isolation server-side | ✅ | `resolveOrganizationId`; all queries filter `organization_id` | 🔵 pen-test |
| 1.5 | Platform admin must select a tenant | ✅ | 400 when `organizationId` missing | — |
| 1.6 | Admission manager parity with admin for operations | ✅ | Included in `ADMIN_ROLES` and `CONFIG_ROLES` | Confirm exact client scope |

## 2. Working hours and availability

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 2.1 | Organization working hours | ✅ | `organization_settings`; `/v1/settings` | — |
| 2.2 | Per-counsellor schedules | ✅ | `counsellor_work_schedules`; `/v1/team/:id/schedule` | — |
| 2.3 | Breaks, holidays, leave, custom hours | ✅ | `counsellor_schedule_exceptions`; `workingHours.ts` + tests | — |
| 2.4 | Timezone correctness incl. overnight | ✅ | Unit tests for overnight and previous-day | — |
| 2.5 | Enforce outside-hours policy | ✅ | Fastify `onRequest` gate; `full_access/read_only/restricted` | — |
| 2.6 | Show counsellor their access state | ✅ | `/v1/me/access`; Schedule and Performance pages | — |
| 2.7 | Admin exemption | ✅ | Gate skips admin/owner/platform admin | — |
| 2.8 | Fail-open on internal error | ✅ | Logged; avoids tenant lockout | 🔵 monitor |

## 3. Students

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 3.1 | Student records with contact/profile | ✅ | `students` table; `StudentsPage` | — |
| 3.2 | Duplicate prevention by phone | ✅ | Generated `normalized_phone` + unique index | — |
| 3.3 | Soft delete / archive | ✅ | `deleted_at`; DELETE route | — |
| 3.4 | College preferences with priority/interest | ✅ | `student_college_preferences` | — |
| 3.5 | Assignment history + one active assignee | ✅ | `counsellor_assignments` partial unique index | — |
| 3.6 | Manual and automatic assignment | ✅ | `assignment.ts`; `auto_assignment_mode` | 🔵 load test |
| 3.7 | Call outcomes and statuses | ✅ | `/call-outcome`; `call_status`, `status` | — |
| 3.8 | Not interested + reason taxonomy | ✅ | `/not-interested`; rejection reason enum | — |
| 3.9 | Reactivate | ✅ | `/reactivate` resets retry/rejection | — |
| 3.10 | Interactions timeline | ✅ | `lead_interactions` | — |
| 3.11 | Counsellor sees only own students | ✅ | Query scoping in `students.ts` | 🔵 verify with real data |
| 3.12 | Bulk import (CSV/Meta) | 🟡 | Meta webhook + simulator implemented; CSV import remains client-side legacy | 🔵 decide server CSV import |

## 4. Colleges and courses

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 4.1 | College catalogue | ✅ | `colleges`; `CollegesPage` | — |
| 4.2 | Course catalogue with fees | ✅ | `college_courses`; fees in paise | — |
| 4.3 | Archive college/course | ✅ | Status + DELETE routes | — |
| 4.4 | College–campaign association | ✅ | `campaigns.college_id`; detail response | — |
| 4.5 | Audit of changes | ✅ | `writeAudit` on mutations | — |

## 5. Campaigns and WhatsApp

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 5.1 | Campaign CRUD | ✅ | `campaigns.ts` | — |
| 5.2 | Media and message templates | ✅ | `campaign_media`, `campaign_message_templates` | — |
| 5.3 | Link students to campaigns | ✅ | `campaign_students` | — |
| 5.4 | Bulk WhatsApp queueing | ✅ | `/messages/bulk`; consent-aware | — |
| 5.5 | Per-channel consent history | ✅ | `communication_consents`; `consent.ts` + tests | — |
| 5.6 | Consent blocks outbound even if UI bypassed | ✅ | Server gate before adapter | — |
| 5.7 | WhatsApp adapter | 🟡 | Mock verified; Meta Cloud implemented | 🔵 Meta business account + token |
| 5.8 | Delivery status webhook | 🟡 | Handler implemented with HMAC | 🔵 live webhook test |
| 5.9 | Template approval workflow | 🟡 | Stored status; no Meta submission API | 🔵 decide automation |

## 6. Calls and telephony

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 6.1 | Real outbound calling | 🟡 | Exotel adapter implemented; mock returns `simulated` | 🔵 Exotel account, caller ID |
| 6.2 | Never fake a successful call | ✅ | Mock status `simulated`; live flag gated | — |
| 6.3 | Call attempt persistence (extended) | ✅ | `voice_call_attempts` new columns | — |
| 6.4 | Call status webhook | 🟡 | `/v1/webhooks/telephony` + shared secret | 🔵 live callback test |
| 6.5 | Recording URL support | 🟡 | Column + adapter hook | 🔵 storage/consent policy |
| 6.6 | Retry policy | ✅ | `retry.ts` + unit tests; scheduler materialises due retries | 🔵 soak test |
| 6.7 | Maximum attempts → unresolved | ✅ | Enforced in call-outcome | — |

## 7. Follow-ups and notifications

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 7.1 | Follow-up tasks with due dates | ✅ | `follow_up_tasks` | — |
| 7.2 | Complete/cancel/reschedule | ✅ | `/v1/follow-ups/:id` | — |
| 7.3 | Missed follow-up detection | ✅ | Scheduler job | — |
| 7.4 | In-app notifications | ✅ | `notifications`; performance page | — |
| 7.5 | Email/SMS notification channels | ⛔ | Not implemented for ops events | 🔵 priority |

## 8. Dashboards and reporting

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 8.1 | Real metrics from persisted activity | ✅ | `metrics.ts` aggregation | 🔵 validate against real data |
| 8.2 | Per-counsellor performance | ✅ | `/v1/reports/overview`, `/me` | — |
| 8.3 | Leaderboard | ✅ | `scoring.ts` + `/leaderboard`; visibility setting | — |
| 8.4 | Trends | ✅ | `/reports/trends` | — |
| 8.5 | Hourly reports | ✅ | Idempotent generator + scheduler | — |
| 8.6 | Notifications for managers | ✅ | Generated with hourly reports | — |
| 8.7 | Configurable scoring weights | ✅ | `scoring_weights` in settings | — |
| 8.8 | Export (CSV/PDF) | ⛔ | Not implemented server-side | 🔵 format needed |
| 8.9 | Frontend charts | ✅ | Lightweight bars in `PerformancePage` | Optional chart library |

## 9. AI and integrations

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 9.1 | Provider adapter abstraction | ✅ | `adapters/*` | — |
| 9.2 | Honest status endpoint | ✅ | `/v1/integrations/status` | — |
| 9.3 | Sarvam transcription/TTS | 🟡 | Implemented | 🔵 credentials |
| 9.4 | Sarvam conversation analysis | ⛔ | Throws `NotImplementedByProviderError` by design | 🔵 vendor contract + implementation |
| 9.5 | Deterministic summaries | ✅ | Only states reasons present in text | — |
| 9.6 | Meta Lead Ads | 🟡 | Webhook + dedupe + simulator | 🔵 Meta app |
| 9.7 | Object storage | 🟡 | Mock + S3 target | 🔵 bucket |
| 9.8 | Integration settings UI | ✅ | `IntegrationsPage` | — |
| 9.9 | Integration CRUD + status | ✅ | `external_integrations` | — |
| 9.10 | Secrets never stored in integration config | ✅ | Config is non-secret only | 🔵 review |

## 10. Platform, migration and operations

| # | Requirement | Status | Evidence / notes | Remaining |
| --- | --- | --- | --- | --- |
| 10.1 | Fix migration runner so 004 applies | ✅ | Rewritten `migrate.ts` | 🔵 run on real DB |
| 10.2 | Ordered, transactional, advisory-locked migrations | ✅ | Same | — |
| 10.3 | Down migrations | ✅ | `--down` + `005_operations.down.sql` | — |
| 10.4 | Background jobs | ✅ | `jobs/scheduler.ts` | 🔵 multi-replica soak |
| 10.5 | Existing auth/demo/API/billing preserved | ✅ | Additive changes; builds pass | 🔵 regression run |
| 10.6 | Documentation set (10 files) | ✅ | `docs/` | — |
| 10.7 | Tests | ✅ backend unit / ⛔ frontend | 28 tests pass | 🔵 add frontend + DB integration |

## 11. Explicit non-claims

These are deliberately **not** claimed as delivered:

- No real phone call, WhatsApp message or AI analysis has been executed from this
  environment.
- No production database migration has been run here.
- No frontend automated tests exist.
- AI call summaries are conservative/deterministic, not generated by a live LLM.
- Sarvam `analyzeConversation` is unimplemented and fails loudly.

## 12. Customer inputs needed to go live

1. PostgreSQL 16 + Redis 7 endpoints (or approval to use the provided Docker stack).
2. WhatsApp Cloud API business account, phone number id, token, approved templates.
3. Exotel account, caller ID, subdomain, webhook secret.
4. Sarvam API key and confirmation of the conversation-analysis contract.
5. Meta app id/secret, verify token, page token.
6. S3-compatible bucket and credentials.
7. Decision on email/SMS operational notifications.
8. Decision on server-side CSV import and report export formats.
9. Security review / penetration test window.
